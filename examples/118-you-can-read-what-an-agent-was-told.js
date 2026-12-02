/** MODULES=+bots: the instructions an agent's last request ran on, section by section with who adds each, a mid-thread
 * change marked where it happened, and its tools; a later compaction or a fork that hasn't answered doesn't change it */
import { getCurrentSystemPrompt, getCurrentTools } from '@earendil-works/pi-ai/utils/transcript'
import { answered, api, check, done, postEntry, say, scriptedRunner, server } from './lib.js'

await server({ MODULES: '+bots' })
/** The system prompt and tools in effect for the model's last request, as Pi replays them */
let asked
await scriptedRunner('laptop', (request) => {
	asked = {
		prompt: getCurrentSystemPrompt(request.messages),
		tools: getCurrentTools(request.messages).map((tool) => tool.name),
	}
	return say('ok')
})
const made = await api('POST', '/api/bots', {
	name: 'bot1',
	to: 'echo/echo@laptop',
	instructions: 'Answer like a pirate.',
})
const home = made.json.home
await postEntry(home, 'hi', 'bot1')
let thread = await answered(home)
const conversation = (await api('GET', `/api/threads/${home}`)).json.agents[0].conversation
const prompt = async (of = conversation) =>
	(await api('GET', `/api/conversations/${of}/prompt`)).json
let told = await prompt()
check(
	told.sections.map((section) => section.text).join('\n\n') === asked.prompt &&
		told.tools.map((tool) => tool.name).join() === asked.tools.join() &&
		told.at !== null &&
		told.sections.every((section) => !section.updated),
	'its instructions are those its request ran on, in order, and its tools the ones offered',
	JSON.stringify([told, asked]),
)
check(
	told.sections.some(
		(section) => section.from === 'bots' && section.text.includes('Answer like a pirate.'),
	) && told.sections.some((section) => section.key === 'instructions' && section.from === 'arbe'),
	"each section says who adds it: the bot's own instructions come from bots, the thread's from arbe",
	JSON.stringify(told.sections.map(({ key, from }) => [key, from])),
)

await api('POST', '/api/bots', { name: 'bot1', instructions: 'Answer like a parrot.' })
const before = told.at
await postEntry(home, 'again', 'bot1')
thread = await answered(home, 2)
told = await prompt()
const bot = told.sections.find((section) => section.key === 'bot')
check(
	bot?.text.includes('Answer like a parrot.') &&
		bot.updated > before &&
		told.at > before &&
		told.sections.filter((section) => section.updated).length === 1 &&
		told.sections.map((section) => section.text).join('\n\n') === asked.prompt,
	'a change mid-thread shows once the agent ran on it, marked as an update from then, and the turn time moves on',
	JSON.stringify(told),
)

const fork = await api('POST', `/api/threads/${home}/fork`, {
	at: thread.entries.at(-1).id,
	title: 'fork',
})
const forked = (await api('GET', `/api/threads/${fork.json.id}`)).json.agents[0]?.conversation
check(
	forked !== undefined && (await prompt(forked)).at === null,
	'a fork that has not answered yet says so, rather than showing what its source ran on',
	JSON.stringify([fork.json, forked && (await prompt(forked))]),
)

const was = JSON.stringify(told)
await api('POST', `/api/threads/${home}/compact`, {})
check(
	JSON.stringify(await prompt()) === was,
	'compacting afterwards leaves what the last request ran on as it was',
	JSON.stringify(await prompt()),
)

done()
