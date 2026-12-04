/** A script finds and calls every tool its agent has, though the prompt describes each tool once; a plain thread has no
 * bot tool */
import {
	createThread,
	sendEntry,
	answered,
	answers,
	check,
	done,
	say,
	scriptedRunner,
	server,
	text,
} from './lib.js'
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux'

await server()
let request
const script = String.raw`
const names = ALL_TOOLS.map((tool) => tool.name)
const ran = await tools.bash({ command: 'echo from-bash' })
const runners = await tools.runners({})
const threads = await tools.threads({})
return JSON.stringify({ names, bash: ran.output, runners, threads })`
await scriptedRunner('here', (asked) => {
	request = asked
	const last = asked.messages.at(-1)
	if (last.role === 'toolResult') return say(text(last))
	return fauxAssistantMessage([fauxToolCall('codemode', { code: script })], {
		stopReason: 'toolUse',
	})
})

const id = await createThread('scripts')
await sendEntry(id, 'run a script', 'echo/echo@here')
const answer = answers(await answered(id))[0]?.data.body ?? ''
const found = /\{.*\}/s.exec(answer)?.[0]
const result = found ? JSON.parse(found) : {}
/** Pi offers tools in system messages, as they're added */
const tools = request.messages.flatMap((message) => message.toolsAdded ?? [])
const offered = tools.map((tool) => tool.name)
const scriptable = offered.filter((name) => name !== 'codemode')
check(
	scriptable.length > 5 &&
		scriptable.every((name) => result.names?.includes(name)) &&
		result.bash?.trim() === 'from-bash' &&
		result.runners?.includes('here') &&
		result.threads?.includes('scripts'),
	'a script finds every tool its agent is offered, and calls them',
	JSON.stringify([offered, answer]),
)

const system = JSON.stringify(request.messages.map((message) => message.sections ?? {}))
const twice = tools.filter(
	(tool) =>
		tool.name !== 'codemode' && system.includes(JSON.stringify(tool.description).slice(1, -1)),
)
check(
	twice.length === 0 && scriptable.every((name) => system.includes(`\`${name}\``)),
	"the prompt names each tool for scripts, but describes it only in the tool's own declaration",
	JSON.stringify(twice.map((tool) => tool.name)),
)
check(!offered.includes('bot'), 'a plain thread has no bot tool', JSON.stringify(offered))

done()
