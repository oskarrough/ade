/** MODULES=+notes: a thread's notes are one scratchpad a person and its agent keep together; the agent reads them before
 * every request and changes them with its tool, two edits from the same text both land, and the notes outlive a restart */
import { getCurrentSystemPrompt } from '@earendil-works/pi-ai/utils/transcript'
import {
	answered,
	api,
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
} from './lib.js'

const env = { MODULES: '+notes' }
let srv = await server(env)
/** What the agent's last request was told */
let prompt = ''
await scriptedRunner('laptop', (request) => {
	prompt = getCurrentSystemPrompt(request.messages)
	const last = request.messages.findLast((message) => message.role !== 'system')
	if (last.role === 'toolResult') return say('noted')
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

await kill(srv)
srv = await server(env)
check(
	(await api('GET', notes)).json.text === now.text,
	'a restart keeps the notes',
	JSON.stringify((await api('GET', notes)).json),
)

await kill(srv)
done()
