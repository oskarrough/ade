import { createHash, randomUUID } from 'node:crypto'
import { closeSync, openSync, renameSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { SqliteStorage } from '@earendil-works/pi-durable/storage/sqlite'
import { NodeSqliteDatabase } from '@earendil-works/pi-durable/storage/sqlite/node'

const imageTable =
	'create table arbe_images (hash text primary key, data text not null) strict, without rowid;'
const imageTrigger = `
	create trigger if not exists arbe_pack_images after insert on entries
	when instr(new.record, '"image"') > 0
	begin
		update entries set record = packed.record
		from (select arbe_pack_images(new.record) as record limit 1) packed
		where id = new.id and packed.record is not null;
	end;
`

/** A message's images and Pi's model-facing parts, including overrides that a provider replays instead. */
function* images(entry) {
	const parts = (message) => (Array.isArray(message?.content) ? message.content : [])
	const isImage = (part) => part?.type === 'image' && typeof part.data === 'string'
	if (entry.kind === 'arbe.message' && Array.isArray(entry.data?.images))
		for (const part of entry.data.images) if (isImage(part)) yield part
	for (const message of entry.model ?? [])
		for (const part of parts(message)) if (isImage(part)) yield part
	for (const edit of entry.edits ?? [])
		for (const message of edit.messages ?? [])
			for (const part of parts(message)) if (isImage(part)) yield part
}

/** Keep the exact base64 string, including its spelling, so reopening a conversation returns the same image parts. */
function packer(db) {
	const put = db.prepare('insert into arbe_images values (?, ?) on conflict(hash) do nothing')
	return (record) => {
		const entry = JSON.parse(record)
		let packed = false
		for (const image of images(entry)) {
			const hash = createHash('sha256').update(image.data).digest('hex')
			put.run(hash, image.data)
			image.data = hash
			packed = true
		}
		return packed ? JSON.stringify({ ...entry, arbeImageRefs: true }) : null
	}
}

const has = (db, name) =>
	Boolean(db.prepare('select 1 from sqlite_schema where name = ?').get(name))

/** Rewrite only entry payloads, with their image rows and the new schema in the same transaction. */
function convertImages(db, file, onBackup) {
	if (!has(db, 'entries') || has(db, 'arbe_images')) return
	const ids = db.prepare(`select id from entries where instr(record, '"image"') > 0`).all()
	if (!ids.length) return
	const backup = `${file}.before-images-${Date.now()}-${randomUUID()}`
	const staging = `${backup}.partial`
	closeSync(openSync(staging, 'wx', 0o600))
	try {
		db.prepare('vacuum into ?').run(staging)
		renameSync(staging, backup)
	} finally {
		rmSync(staging, { force: true })
	}
	onBackup(backup)
	console.log(`storing each image once; the store as it was is in ${backup}`)
	db.exec('begin immediate')
	try {
		db.exec(imageTable + imageTrigger)
		const pack = packer(db)
		const read = db.prepare('select record from entries where id = ?')
		const write = db.prepare('update entries set record = ? where id = ?')
		let changed = false
		for (const { id } of ids) {
			const packed = pack(read.get(id).record)
			if (packed === null) continue
			write.run(packed, id)
			changed = true
		}
		// VACUUM is its own operation. Remember to finish reclaiming the space if the house stops after commit.
		if (changed) db.exec('create table arbe_images_repack (pending integer) strict')
		db.exec('commit')
	} catch (error) {
		db.exec('rollback')
		throw error
	}
}

/** Images and their references are written by the same SQLite transaction Pi Durable uses to commit entries. */
export async function openImageStorage(file, onBackup) {
	const db = new DatabaseSync(file, { timeout: 5000 })
	try {
		const started = performance.now()
		convertImages(db, file, onBackup)
		if (has(db, 'arbe_images_repack')) {
			console.log('reclaiming the space the extra copies took')
			try {
				db.exec(
					'pragma wal_checkpoint(truncate); vacuum; drop table arbe_images_repack; pragma wal_checkpoint(truncate)',
				)
				console.log(
					`stored each image once and reclaimed the space in ${((performance.now() - started) / 1000).toFixed(1)}s`,
				)
			} catch (error) {
				if (error.errcode !== 13) throw error // SQLITE_FULL: the store is converted; only shrinking it can wait.
				console.error('not enough disk space to shrink the store; will try again next start')
			}
		}
		// The read model's worker checkpoints off the server thread; Pi only does it if the worker has fallen far behind.
		db.exec(
			'pragma journal_mode = wal; pragma synchronous = normal; pragma wal_autocheckpoint = 100000',
		)
		// Install the function before opening Pi: the trigger deliberately stops a server that cannot read references from writing.
		let pack
		db.function('arbe_pack_images', (record) => (pack ??= packer(db))(record))
		const storage = await SqliteStorage.open(new NodeSqliteDatabase(db))
		if (!has(db, 'arbe_images')) db.exec(`begin immediate; ${imageTable} ${imageTrigger} commit`)
		else db.exec(imageTrigger)
		return withImages(storage, db)
	} catch (error) {
		if (db.isOpen) db.close()
		throw error
	}
}

/** Restore the original entries at Pi's storage boundary, before either replay or a caller sees them. */
function withImages(storage, db) {
	const read = db.prepare('select data from arbe_images where hash = ?')
	const restore = (entry, cache = new Map()) => {
		if (!entry?.arbeImageRefs) return entry
		for (const image of images(entry)) {
			const hash = image.data
			if (!cache.has(hash)) {
				const found = read.get(hash)
				if (!found) throw new Error(`Missing image ${hash} in entry ${entry.id}`)
				cache.set(hash, found.data)
			}
			image.data = cache.get(hash)
		}
		delete entry.arbeImageRefs
		return entry
	}
	const entry = storage.entry.bind(storage)
	const scan = storage.scanEntries.bind(storage)
	const head = storage.findLatestHeadMarker.bind(storage)
	const close = storage.close.bind(storage)
	const reading = new Set()
	let closing = false
	const whileOpen = async (load) => {
		if (closing) throw new Error('Storage is closed')
		const work = load()
		reading.add(work)
		try {
			return await work
		} finally {
			reading.delete(work)
		}
	}
	return Object.assign(storage, {
		entry: (first, ...rest) =>
			whileOpen(async () => {
				const found =
					rest.length === 2 ? await entry(first, rest[0], rest[1]) : await entry(first, rest[0])
				if (found) restore(found.entry)
				return found
			}),
		scanEntries: (...args) =>
			whileOpen(async () => {
				const page = await scan(...args)
				const cache = new Map()
				for (const entry of page.items) restore(entry, cache)
				return page
			}),
		findLatestHeadMarker: (...args) => whileOpen(async () => restore(await head(...args))),
		close: async (...args) => {
			closing = true
			await Promise.allSettled(reading)
			return close(...args)
		},
	})
}
