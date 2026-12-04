/**
 * MODULES=+schedule: a thread answers the thread that started it every time its agent finishes, not only on the turn
 * that held the question. After a first answer, a turn started only by its own scheduled task still reports back; once a
 * person asks in the child, the child's answers stay there.
 */
import {
	api,
	brief,
	call,
	check,
	createThread,
	done,
	sendEntry,
	quiet,
	say,
	scriptedRunner,
	server,
	text,
	until,
	view,
} from './lib.js'

await server({ MODULES: '+schedule' })
await scriptedRunner('bot', (request) => {
	const last = request.messages.findLast((m) => m.role !== 'system')
	const t = text(last)
	if (last.role === 'toolResult') return say(last.isError ? `failed: ${t}` : 'on it')
	if (t.includes('please delegate'))
		return call('send', { title: 'work', body: 'check later', to: 'echo/echo@bot' })
	if (t.includes('check later')) return call('schedule', { in: '1s', instructions: 'report back' })
	if (t.includes('schedule mine')) return call('schedule', { in: '1s', instructions: 'ping me' })
	if (t.includes('report back')) return say('all done')
	if (t.includes('ping me')) return say('pinged')
	return say(`Got it: ${t.slice(0, 200)}`)
})

const parent = await createThread('parent')
await sendEntry(parent, 'please delegate', { runner: 'bot', model: 'echo/echo' })
const child = await until(
	async () => (await api('GET', '/api/threads')).json.find((t) => t.parent === parent)?.id,
)
const fromChild = async () =>
	(await view(parent)).entries.filter((e) => e.data.from === child).map((e) => e.data.body)

check(
	Boolean(await until(async () => (await fromChild()).includes('on it'))),
	'the first answer reaches the parent',
	brief(await view(parent)),
)
const report = await until(async () => (await fromChild()).includes('all done'), 10000)
check(
	Boolean(report),
	'the answer after its own scheduled task reaches the parent too',
	brief(await view(parent)),
)
const asked = (await view(child)).entries.find((e) => e.data.from === parent)
const answer = (await view(parent)).entries.find((e) => e.data.body === 'all done')
check(
	answer?.data.re?.join() === String(asked?.id) && answer?.data.to?.join() === 'echo@bot',
	"it answers the parent's post and wakes the parent's agent",
	JSON.stringify(answer?.data),
)
check(
	Boolean(
		await until(async () =>
			(await view(parent)).entries.some((e) => e.data.answer && e.data.body.includes('all done')),
		),
	),
	"the parent's agent woke to it",
	brief(await view(parent)),
)

await sendEntry(child, 'schedule mine', 'echo/echo@bot')
check(
	Boolean(
		await until(
			async () => (await view(child)).entries.some((e) => e.data.body === 'pinged'),
			10000,
		),
	),
	"the task a person's message set runs in the child",
	brief(await view(child)),
)
await quiet()
const heard = await fromChild()
check(
	!heard.includes('pinged') && heard.filter((body) => body === 'on it').length === 1,
	'once a person asks in the child, its answers stay there',
	JSON.stringify(heard),
)

done()
