/** A message's address, thread/message, its id alone or its link, opens that one message whole: for an agent in another
 * thread, for `arbe read` and through the API; a fork opens its parent's messages under the same ids, and a thread that
 * doesn't show a message says which one does */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import {
	answered,
	api,
	base,
	call,
	check,
	createThread,
	done,
	sendEntry,
	repo,
	say,
	scriptedRunner,
	server,
	text,
} from './lib.js'

await server()
await scriptedRunner('laptop', (request) => {
	const last = request.messages.findLast((m) => m.role !== 'system')
	if (last.role === 'toolResult') return say(text(last))
	const address = /open (\S+)/.exec(text(last))?.[1]
	return address ? call('threads', { message: address }) : say('noted')
})
const cli = async (...args) =>
	(
		await promisify(execFile)(process.execPath, ['bin.js', '--server', base, ...args], {
			cwd: repo,
			timeout: 8000,
		})
	).stdout

const source = await createThread('the failure')
// Longer than a thread's tail shows a message, so whole means whole
const long = `The build failed at step 3.\n${'x'.repeat(3000)}\nEND OF LOG`
const posted = (await sendEntry(source, long)).json.entry
const later = (await sendEntry(source, 'a later message, not the one')).json.entry

const reader = await createThread('the worker')
await sendEntry(reader, `open ${source}/${posted}`, { runner: 'laptop', model: 'echo/echo' })
const read = (await answered(reader)).entries.at(-1).data.body
check(
	read.includes('The build failed at step 3.') &&
		read.includes('END OF LOG') &&
		!read.includes('a later message'),
	'an agent in another thread opens a message by its address, and gets that message whole',
	read.slice(0, 300),
)

for (const address of [
	`${source}/${posted}`,
	String(posted),
	`${base}/?thread=${source}&message=${posted}`,
]) {
	const out = await cli('read', address).catch((error) => error.stderr || error.message)
	check(
		out.includes('END OF LOG') && !out.includes('a later message'),
		`arbe read ${address.startsWith('http') ? 'a message link' : address} prints that message alone`,
		out.slice(0, 300),
	)
}

const { json: fork } = await api('POST', `/api/threads/${source}/fork`, { at: later })
const inFork = await api('GET', `/api/messages/${posted}?thread=${fork.id}`)
check(
	inFork.json.thread === fork.id && inFork.json.entry?.id === posted,
	"a fork opens its parent's message under the same address",
	JSON.stringify(inFork.json).slice(0, 300),
)

const elsewhere = await api('GET', `/api/messages/${posted}?thread=${reader}`)
check(
	elsewhere.status === 404 && elsewhere.json.error?.includes(`thread ${source} does`),
	"a thread that doesn't show the message says which one does",
	JSON.stringify(elsewhere.json),
)

done()
