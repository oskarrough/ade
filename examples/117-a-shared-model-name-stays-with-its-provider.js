/**
 * A model id two providers offer resolves only to a provider already in use: an agent's own, or the thread's agent's.
 * With none in use, arbe doesn't guess; it refuses and lists the choices as you'd write them.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import {
	answered,
	answers,
	api,
	check,
	createThread,
	dir,
	done,
	sendEntry,
	runner,
	server,
	until,
	view,
} from './lib.js'

await server()
const agentDir = path.join(dir, 'pi')
mkdirSync(path.join(agentDir, 'extensions'), { recursive: true })
writeFileSync(
	path.join(agentDir, 'extensions', 'two.js'),
	`import { fauxProvider, fauxAssistantMessage, fauxText, fauxToolCall } from ${JSON.stringify(import.meta.resolve('@earendil-works/pi-ai/providers/faux'))}
export default function(pi) {
	for (const name of ['alpha', 'beta']) {
		const faux = fauxProvider({provider: name, models: [{id: 'same'}, {id: name + '-own'}]})
		const reply = (context) => {
			const last = context.messages.at(-1)
			const said = typeof last.content === 'string' ? last.content : last.content.map((part) => part.text ?? '').join('')
			if (last.role === 'user' && said.includes('ask same'))
				return fauxAssistantMessage([fauxToolCall('send', {to: 'same@desk', body: 'from ' + name})], {stopReason: 'toolUse'})
			return fauxAssistantMessage([fauxText(last.role === 'toolResult' ? 'posted' : name)])
		}
		faux.setResponses(Array.from({length: 50}, () => reply))
		pi.registerProvider(faux.provider)
	}
}`,
)
await runner('desk', { env: { PI_CODING_AGENT_DIR: agentDir } })
const modelOf = async (id) => (await view(id)).agents.find((agent) => !agent.to?.name)?.to?.model

// Both providers have run `same` here, so neither is the one model of that id the runner knows
for (const provider of ['alpha', 'beta']) {
	const id = await createThread(`${provider} by name`)
	await sendEntry(id, 'hi', `${provider}/same@desk`)
	await answered(id)
}

const nobody = await createThread('nothing in use')
const refused = await sendEntry(nobody, 'hi', 'same@desk')
const said = refused.json.error ?? ''
check(
	refused.status >= 400 &&
		said.includes('alpha/same@desk') &&
		said.includes('beta/same@desk') &&
		!/Error:/.test(said) &&
		!said.startsWith('desk:'),
	'with no provider in use, a shared name is refused with the choices written out',
	JSON.stringify(refused),
)

const switched = await createThread('a person switches by name')
await sendEntry(switched, 'hi', 'alpha/alpha-own@desk')
await answered(switched)
await sendEntry(switched, 'again', 'same@desk')
const thread = await answered(switched, 2)
check(
	(await modelOf(switched)) === 'alpha/same' &&
		thread &&
		answers(thread).at(-1)?.data.body === 'alpha',
	"a person naming a shared model gets it from the thread's agent's provider",
	JSON.stringify({ model: await modelOf(switched), last: thread?.entries.at(-1)?.data }),
)

const asker = await createThread('an agent asks by name')
await sendEntry(asker, 'ask same', 'beta/beta-own@desk')
await answered(asker)
const child = await until(async () =>
	(await api('GET', '/api/threads')).json.find((row) => row.parent === asker),
)
const childThread = child && (await answered(child.id))
check(
	child &&
		(await modelOf(child.id)) === 'beta/same' &&
		answers(childThread).at(-1)?.data.body === 'beta',
	'an agent naming a shared model gets it from its own provider',
	JSON.stringify({ child, model: child && (await modelOf(child.id)) }),
)
done()
