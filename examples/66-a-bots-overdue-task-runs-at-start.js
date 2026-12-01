/**
 * MODULES=+bots,+schedule: a task a bot set for herself that fell due while arbe was down runs when it starts, and arbe
 * answers the page meanwhile
 */
import {
	answered,
	api,
	call,
	check,
	createThread,
	done,
	kill,
	postEntry,
	say,
	scriptedRunner,
	server,
	sleep,
	text,
	until,
	view,
} from './lib.js'

const env = { MODULES: '+bots,+schedule' }
let srv = await server(env)
await scriptedRunner('laptop', (request) => {
	const last = request.messages.findLast((m) => m.role !== 'system')
	if (last.role === 'toolResult') return say(last.isError ? `failed: ${text(last)}` : 'set')
	const asked = text(last).match(/^schedule (\S+) (.*)/)
	if (asked) return call('schedule', { in: asked[1], instructions: asked[2] })
	return say(`got: ${text(last)}`)
})
await api('POST', '/api/bots', { name: 'wren', to: 'echo/echo@laptop' })
const id = await createThread('ci')
await postEntry(id, 'schedule 2s check CI on #412', 'wren')
await answered(id)
const [task] = (await api('GET', `/api/threads/${id}/schedule`)).json

await kill(srv)
// Down until the task is overdue, as over a night with a morning task
await sleep(Math.max(0, task.at - Date.now()) + 500)
srv = await server(env)

/** Its answer, or null once `ms` pass without one, as when arbe has frozen */
const within = (ms, promise) => Promise.race([promise, sleep(ms).then(() => null)])
const ran = await within(
	15000,
	until(async () => {
		const thread = await view(id)
		const fired = thread.entries.find((entry) => entry.data.scheduledTask)
		const reply = fired && thread.entries.find((entry) => entry.id > fired.id && entry.data.answer)
		return reply && { fired, reply }
	}, 15000),
)
check(
	ran?.fired.data.author === 'wren' && ran.reply.data.body.includes('check CI on #412'),
	'her overdue task runs once arbe starts, and she answers it',
	JSON.stringify(ran),
)
const listed = await within(2000, api('GET', '/api/threads'))
check(listed?.status === 200, 'and arbe answers the thread list meanwhile, at once')
done()
