/** MODULES=+notes: a thread's notes are one scratchpad a person and its agent keep together; the agent reads them before
 * every request and changes them with its tool, two edits from the same text both land, and the notes outlive a restart */
import WebSocket from 'ws'
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux'
import { getCurrentSystemPrompt } from '@earendil-works/pi-ai/utils/transcript'
import {
	answered,
	api,
	base as house,
	call,
	check,
	createThread,
	done,
	kill,
	owner,
	postEntry,
	say,
	scriptedRunner,
	server,
	text,
	until,
	view,
} from './lib.js'

const env = { MODULES: '+notes,+inbox,-auto-title' }
let srv = await server(env)
/** What the agent's last request was told */
let prompt = ''
const held = Promise.withResolvers()
const stopping = Promise.withResolvers()
await scriptedRunner('laptop', async (request) => {
	prompt = getCurrentSystemPrompt(request.messages)
	const last = request.messages.findLast((message) => message.role !== 'system')
	if (last.role === 'toolResult') return say('noted')
	if (text(last) === 'hold the delivery') {
		await held.promise
		return say('delivered')
	}
	if (text(last) === 'delivery to stop') {
		await stopping.promise
		return say('too late')
	}
	if (text(last) === 'deliver silently') return say('')
	if (text(last) === 'ask for a colour')
		return call('ask_person', { body: 'Choose: delivery bag\n\nWhat colour?' })
	if (text(last) === 'fail the delivery')
		return fauxAssistantMessage([], { stopReason: 'error', errorMessage: 'no delivery' })
	return text(last).includes('tick milk')
		? call('notes', { tick: ['milk'], add: ['- [ ] call the vet'] })
		: say('ok')
})

const id = await createThread('errands')
const notes = `/api/threads/${id}/notes`
const typed = await api('POST', notes, { text: 'Shop:\n- [ ] milk\n- [ ] eggs', base: '' })
check(
	typed.status < 300 &&
		typed.json.text === 'Shop:\n- [ ] milk\n- [ ] eggs' &&
		typed.json.by === owner,
	'a person writes the notes, and they say who touched them last',
	JSON.stringify(typed.json),
)

// Two people, or a person and an agent, each editing the text they last saw: both edits stay
const base = typed.json.text
await api('POST', notes, { text: `${base}\n- [ ] bread`, base })
await api('POST', notes, { text: base.replace('eggs', 'a dozen eggs'), base })
let now = (await api('GET', notes)).json.text
check(
	now === 'Shop:\n- [ ] milk\n- [ ] a dozen eggs\n- [ ] bread',
	'two edits made from the same text both land',
	JSON.stringify(now),
)
await api('POST', notes, { text: now.replace('bread', 'rye bread'), base: now })
await api('POST', notes, { text: now.replace('bread', 'sourdough'), base: now })
now = (await api('GET', notes)).json.text
check(
	now.includes('rye bread') && now.includes('sourdough'),
	'two edits of one line keep both versions rather than drop either',
	JSON.stringify(now),
)

await postEntry(id, 'hi', 'echo/echo@laptop')
await answered(id)
check(
	prompt.includes('a dozen eggs'),
	'the agent reads the notes before its request, unasked',
	prompt.slice(-400),
)
await api('POST', notes, { add: ['- [ ] stamps'] })
await postEntry(id, 'tick milk please', 'echo/echo@laptop')
await answered(id, 2)
now = (await api('GET', notes)).json
check(
	now.text.includes('- [x] milk') &&
		now.text.endsWith('- [ ] call the vet') &&
		now.text.includes('stamps') &&
		prompt.includes('stamps') &&
		now.by !== owner,
	"the agent ticks and adds with its tool, has read the person's edit since, and is named as the one who touched them",
	JSON.stringify(now),
)

const delivery = await createThread('Delivery')
const mention = '@"Delivery"'
await api('POST', notes, { add: [`- [ ]${mention}`] })
const references = () => api('GET', notes)
check(
	(await references()).json.mentions?.some(
		({ title, id }) => title === 'Delivery' && id === delivery,
	),
	'a mention resolves to the thread it names',
)

const socket = new WebSocket(`${house.replace('http', 'ws')}/ws`)
const updates = []
const subscribed = Promise.withResolvers()
socket.on('message', (message) => {
	const frame = JSON.parse(String(message))
	if (frame.view !== `notes/${id}`) return
	for (const { row } of frame.put) updates.push(row.mentions?.[0]?.state)
	subscribed.resolve(undefined)
})
socket.on('open', () => socket.send(JSON.stringify({ sub: `notes/${id}` })))
await subscribed.promise
const saw = (state, after = 0) => until(async () => updates.indexOf(state, after) >= 0, 8000)
await postEntry(delivery, 'hold the delivery', 'echo/echo@laptop')
check(await saw('working'), 'the open pad hears the mentioned thread start', updates)
held.resolve(undefined)
await answered(delivery)
check(await saw('done'), 'the same mention goes to done when the thread answers', updates)
await api('POST', `/api/threads/${delivery}/read`, {})
check(
	(await references()).json.mentions?.[0]?.state === 'done',
	'reading the answer does not unset done',
)
await postEntry(id, 'check the delivery', 'echo/echo@laptop')
await answered(id, 3)
check(prompt.includes(`${mention}: done`), 'the agent reads the mentioned thread’s current state')
await postEntry(delivery, 'ask for a colour', 'echo/echo@laptop')
check(await saw('waiting'), 'the same mention says when a question waits on a person', updates)
const question = (await view(delivery)).entries.find((entry) => entry.data.waitingOnPerson)
if (question)
	await api('POST', `/api/threads/${delivery}/entries`, {
		body: 'Blue',
		re: [question.id],
		to: 'echo/echo@laptop',
	})
await answered(delivery, 3)
await postEntry(delivery, 'fail the delivery', 'echo/echo@laptop')
check(await saw('failed'), 'the same mention says when the thread fails', updates)
const retry = updates.length
await postEntry(delivery, 'deliver silently', 'echo/echo@laptop')
check(await saw('done', retry), 'a run can succeed without leaving an answer message', updates)
const stop = updates.length
await postEntry(delivery, 'delivery to stop', 'echo/echo@laptop')
await saw('working', stop)
await api('POST', `/api/threads/${delivery}/stop`, {})
check(await saw('idle', stop), 'stopping a run does not show the old outcome', updates)
stopping.resolve(undefined)
socket.close()
now = (await references()).json

await kill(srv)
srv = await server(env)
check(
	(await api('GET', notes)).json.text === now.text,
	'a restart keeps the notes',
	JSON.stringify((await api('GET', notes)).json),
)

await kill(srv)
done()
