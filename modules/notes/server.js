/**
 * Each thread's notes: one scratchpad the people in it and its agents keep together, things not to forget first. Free
 * text, where a `- [ ] ` line is one to tick. People edit it on its page beside the thread; agents read it in their
 * instructions before every request, so an edit reaches them at their next step without a message, and change it with
 * the `notes` tool. Two edits made from the same text merge line by line (merge.js), so neither loses words.
 */
import { arr, obj, opt, str } from '@earendil-works/pi-schema'
import { defineDoc, defineExtension, defineTool } from '@earendil-works/pi-durable'
import { merge } from './merge.js'

export const on = false

/** The most a pad holds, so a runaway agent can't fill every prompt in the thread */
const MOST = 20000

const MARK = /^\s*[-*] \[[ xX]\]\s?/

export function server(core) {
	const Notes = defineDoc({
		kind: 'arbe.notes',
		version: 1,
		scope: 'conversation',
		history: 'latest',
		fork: 'current',
		checkpointWhen: () => true,
		initial: () => ({ text: '', by: '', at: '', rev: 0 }),
	})

	const read = async (threadId) => {
		const doc = await core.snapshot(Notes, threadId)
		return { text: doc?.text ?? '', by: doc?.by ?? '', at: doc?.at ?? '', rev: doc?.rev ?? 0 }
	}

	/** One write: `change` turns the text as it is now into the next, or throws to leave it be */
	async function write(threadId, by, change) {
		await core.conversation(threadId)
		return core.commit(async (tx) => {
			const doc = await tx.doc(Notes, threadId)
			const next = change(doc.text)
			if (next.length > MOST) throw new Error(`The notes hold at most ${MOST} characters`)
			if (next !== doc.text)
				Object.assign(doc, {
					text: next,
					by,
					at: new Date().toISOString(),
					rev: (doc.rev ?? 0) + 1,
				})
			return { text: doc.text, by: doc.by, at: doc.at, rev: doc.rev ?? 0 }
		})
	}

	core.feed.define('notes/', {
		keyOf: () => 'notes',
		all: async (_viewer, param) => [{ key: 'notes', ...(await read(Number(param))) }],
		match: (change, param) =>
			change.type === 'document' &&
			change.record.kind === Notes.definition.kind &&
			change.conversationId === Number(param),
	})

	const section = {
		key: 'notes',
		render: async (input) => {
			const home = await core.home(input.conversationId)
			if (!home) return undefined
			const { text, by } = await read(home.thread)
			// Empty rather than gone, so it keeps its place for when someone writes
			if (!text.trim()) return ''
			return `Your thread's notes, a scratchpad the people here and you keep together; last changed by ${by}. Keep to what they say, and when something on them gets done, by anyone, tick its line with your \`notes\` tool.\n\n${text}`
		},
	}

	const tool = defineTool({
		name: 'notes',
		description:
			"Change your thread's notes, the scratchpad in your instructions that people here edit too: `add` lines at the end (start one with `- [ ] ` to make it tickable), `tick` lines done (by their text or how it starts), `edit` a line and `remove` lines (by their whole text). Leave people's lines to them unless asked.",
		parameters: obj({
			add: opt(arr(str())),
			tick: opt(arr(str())),
			edit: opt(arr(obj({ line: str(), text: str() }))),
			remove: opt(arr(str())),
		}),
		replay: 'unsafe',
		execute: async (args, api) => {
			const home = await core.home(api.conversationId)
			if (!home) throw new Error('Only an agent in a thread has notes')
			const missed = []
			const now = await write(home.thread, home.name ?? 'an agent', (text) => {
				const { next, missed: not } = edited(text, args)
				missed.push(...not)
				return next
			})
			return {
				output: [
					{
						type: 'text',
						text: `${missed.length ? `${missed.join('; ')}.\n\n` : ''}The notes now:\n${now.text || '(empty)'}`,
					},
				],
			}
		},
	})

	return {
		extension: defineExtension({ name: 'arbe.notes', tools: [tool], sections: [section] }),
		/** The notes change as people type, so they go after every other module's section */
		volatility: 3,
		async serve(threadId, query, body, user) {
			if (threadId === undefined) throw new Error("A thread's notes are at /api/threads/:id/notes")
			if (body === undefined) return read(threadId)
			if (typeof body.text === 'string') {
				const base = typeof body.base === 'string' ? body.base : undefined
				if (body.text.length > MOST || (base?.length ?? 0) > MOST)
					throw new Error(`The notes hold at most ${MOST} characters`)
				return write(threadId, user, (now) =>
					base === undefined ? body.text : merge(base, body.text, now),
				)
			}
			return write(threadId, user, (text) => {
				const { next, missed } = edited(text, body)
				if (missed.length) throw new Error(missed.join('; '))
				return next
			})
		},
	}
}

/** The text with lines added, ticked, edited and removed, and what couldn't be found */
function edited(text, { add = [], tick = [], edit = [], remove = [] }) {
	const lines = text ? text.split('\n') : []
	const missed = []
	/** A line by its text, or for a tick by how it starts too; an edit or removal names it whole, so it can't reach a line
	 * someone changed since */
	const find = (named, whole = false) => {
		const want = bare(named)
		const exact = lines.findIndex((line) => bare(line) === want)
		if (exact >= 0) return exact
		if (whole) {
			missed.push(`no line "${named}"`)
			return -1
		}
		const starts = lines.flatMap((line, at) => (want && bare(line).startsWith(want) ? [at] : []))
		if (starts.length === 1) return starts[0]
		missed.push(starts.length ? `"${named}" starts ${starts.length} lines` : `no line "${named}"`)
		return -1
	}
	for (const named of tick) {
		const at = find(named)
		if (at >= 0) lines[at] = `- [x] ${bare(lines[at])}`
	}
	for (const { line, text } of edit) {
		const at = find(line, true)
		if (at >= 0) lines[at] = text
	}
	for (const named of remove) {
		const at = find(named, true)
		if (at >= 0) lines.splice(at, 1)
	}
	// Added lines follow the last line with words, not a trailing blank
	while (add.length && lines.length && !lines.at(-1).trim()) lines.pop()
	lines.push(...add.flatMap((line) => line.split('\n')))
	return { next: lines.join('\n'), missed }
}

const bare = (line) => line.replace(MARK, '').trim()
