/** An @mention asks only when the @s open the message: those bots answer once without joining, and a reply with no @
 * goes back to them. An @ further in only refers to a bot; the message goes where it would have without it. */
import {
	answered,
	answers,
	api,
	check,
	done,
	say,
	scriptedRunner,
	server,
	text,
	view,
} from './lib.js'

await server({ MODULES: '+bots,-auto-title,-memory' })
await scriptedRunner('laptop', async (request) => {
	const system = text(request.messages.find((m) => m.role === 'system') ?? { content: '' })
	return say(system.match(/You are the bot (\w+)/)?.[1] ?? 'agent')
})
await api('POST', '/api/bots', { name: 'Lens', to: 'echo/echo@laptop' })
await api('POST', '/api/bots', { name: 'Sal', to: 'echo/echo@laptop' })
const { id } = (await api('POST', '/api/threads', { title: 'a solo chat' })).json
const post = (body, to) =>
	api('POST', `/api/threads/${id}/entries`, { body, ...(to === undefined ? {} : { to }) })
const asked = async (body) =>
	(await view(id)).entries.findLast((entry) => entry.data.body === body)?.data.to?.join()
const bots = async () =>
	(await view(id)).agents.filter((agent) => agent.to?.name && !agent.visiting).map((a) => a.name)

await post('hello', 'echo/echo@laptop')
await answered(id)

await post('please ask @Lens about this')
let thread = await answered(id, 2)
check(
	(await asked('please ask @Lens about this')) === 'echo@laptop' &&
		answers(thread).at(-1)?.data.author === 'echo@laptop' &&
		!thread.agents.some((agent) => agent.name === 'Lens'),
	'an @ in the middle asks nobody: the message goes to whom it would have without it',
	JSON.stringify([await asked('please ask @Lens about this'), thread.agents]),
)

await post('@Lens @Sal what do you think?')
thread = await answered(id, 4)
check(
	(await asked('@Lens @Sal what do you think?')) === 'Lens,Sal' &&
		answers(thread)
			.slice(2)
			.map((entry) => entry.data.author)
			.sort()
			.join() === 'Lens,Sal',
	'@s that open a message ask those bots',
	JSON.stringify([await asked('@Lens @Sal what do you think?'), answers(thread).slice(2)]),
)
check(
	(await bots()).length === 0 && thread.agents.filter((agent) => agent.visiting).length === 2,
	'and they answer without joining: the thread has no bots as members',
	JSON.stringify(thread.agents),
)

await post('and why?')
thread = await answered(id, 6)
check(
	(await asked('and why?')) === 'Lens,Sal' && (await bots()).length === 0,
	'a reply with no @ goes back to them, and they still only visit',
	JSON.stringify([await asked('and why?'), thread.agents]),
)

await post('join us, Lens', 'Lens')
thread = await answered(id, 7)
check(
	(await bots()).join() === 'Lens',
	'asking a bot on purpose, as the picker does, makes it a member',
	JSON.stringify(thread.agents),
)
done()
