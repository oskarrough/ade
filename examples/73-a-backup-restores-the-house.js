// `arbe backup <folder>` copies the store and arbe.json while the house runs, no keys, and a house started from them has
// every thread back
import { execFile } from 'node:child_process'
import {
	copyFileSync,
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import {
	api,
	base,
	check,
	configDir,
	createThread,
	db,
	done,
	kill,
	postEntry,
	repo,
	server,
	view,
} from './lib.js'

const settings = `${JSON.stringify({ modules: ['+inbox'], memory: { compactAt: 123456 } }, null, '\t')}\n`
writeFileSync(path.join(configDir, 'arbe.json'), settings)
let srv = await server()
const id = await createThread('kept')
await postEntry(id, 'remember the gate code 4711')

const arbe = (...args) =>
	promisify(execFile)(process.execPath, ['bin.js', '--server', base, ...args], { cwd: repo })
const folder = path.join(mkdtempSync(path.join(os.tmpdir(), 'arbe-backup-')), 'backup')
process.on('exit', () => rmSync(path.dirname(folder), { recursive: true, force: true }))

const made = await arbe('backup', folder).catch((error) => error)
const files = existsSync(folder) ? readdirSync(folder).sort() : []
check(
	files.join() === 'arbe.json,arbe.sqlite',
	'a backup is the store and arbe.json, nothing else: no owner key, runner keys or .env',
	JSON.stringify([files, made.stdout ?? made.stderr]),
)
check(
	files.length === 2 &&
		(statSync(folder).mode & 0o777) === 0o700 &&
		files.every((file) => (statSync(path.join(folder, file)).mode & 0o777) === 0o600),
	'only the owner can read it',
)
check(
	/arbe\.sqlite/.test(made.stdout ?? '') && /\d+(\.\d+)? [KMG]?B/.test(made.stdout ?? ''),
	'it prints what it wrote and how big it is',
	made.stdout ?? made.stderr,
)

const again = await arbe('backup', folder).catch((error) => error)
check(
	again.code === 1 &&
		/already/.test(again.stderr) &&
		readdirSync(folder).sort().join() === files.join(),
	'a folder that already holds a backup is refused, not overwritten',
	JSON.stringify([again.code, again.stderr]),
)

// Restore, as the README says: stop the house, put both files in place, start it
await kill(srv)
for (const suffix of ['', '-wal', '-shm']) rmSync(`${db}${suffix}`, { force: true })
copyFileSync(path.join(folder, 'arbe.sqlite'), db)
writeFileSync(path.join(configDir, 'arbe.json'), '{}\n')
copyFileSync(path.join(folder, 'arbe.json'), path.join(configDir, 'arbe.json'))
srv = await server()
const back = await view(id)
check(
	back.entries?.some((entry) => entry.data.body === 'remember the gate code 4711') &&
		readFileSync(path.join(configDir, 'arbe.json'), 'utf8') === settings &&
		(await api('GET', '/api/threads')).json.some((row) => row.id === id),
	'a house started from the backup has its threads and settings back',
	JSON.stringify(back.entries?.map((entry) => entry.data.body)),
)

done()
