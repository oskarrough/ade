/**
 * MODULES=+schedule: a runner runs only its owner's work until they share it. A guest's message, a task a guest
 * scheduled and a guest's @mention of a bot that lives on the owner's runner all stay off it, each saying why in the
 * thread; once the owner shares it, all three run there. Only the owner shares it.
 */
import {
	answered,
	api,
	check,
	createThread,
	done,
	postEntry,
	runner,
	server,
	until,
	view,
} from './lib.js'

await server({ MODULES: '+schedule' })
await runner('laptop')
const sam = 'sam'

const id = await createThread('the owner’s')
await postEntry(id, 'hello', 'echo/echo@laptop')
check(Boolean(await answered(id)), 'the owner’s own runner runs the owner’s work')
await api('POST', '/api/bots', { name: 'ada', to: 'echo/echo@laptop' })

const listed = async () =>
	(await api('GET', '/api/runners')).json.find((one) => one.name === 'laptop')
check((await listed()).shared === false, 'a runner starts private', JSON.stringify(await listed()))

/** What sam's three ways in get: a message to the thread's agent there, a task's run, an @mention of ada */
async function samTries() {
	const before = (await view(id)).entries.length
	const message = await postEntry(id, 'from sam', 'echo/echo@laptop', sam)
	const task = await api(
		'POST',
		'/api/schedule',
		{ instructions: 'sam’s task', thread: id, recipients: ['agent'], in: '1h' },
		sam,
	)
	await api('POST', '/api/schedule', { run: task.json.id }, sam)
	const ran = await until(async () =>
		(await view(id)).entries.find((entry) => entry.data.scheduledTask === task.json.id),
	)
	const mention = await postEntry(id, '@ada from sam', undefined, sam)
	await until(async () => !['working', 'blocked'].includes((await view(id)).status), 15000)
	const after = (await view(id)).entries.slice(before)
	return { message, ran, mention, after }
}

const refused = await samTries()
check(
	refused.message.status === 403 &&
		/laptop is .+'s private runner/.test(refused.message.json.error) &&
		refused.message.json.error.includes('Settings → Runners'),
	'a guest’s message to the owner’s private runner is refused, saying why and where to look',
	JSON.stringify(refused.message),
)
const taskRun = refused.ran?.data
check(
	taskRun && !taskRun.to?.length && /laptop is .+'s private runner/.test(taskRun.picked ?? ''),
	'a guest’s scheduled task posts its run, asks nobody there and says why',
	JSON.stringify(taskRun),
)
check(
	refused.mention.status === 403 &&
		/laptop is .+'s private runner/.test(refused.mention.json.error),
	'a guest @mentioning a bot that lives on the owner’s private runner is refused',
	JSON.stringify(refused.mention),
)
check(
	!refused.after.some((entry) => entry.data.answer),
	'and nothing ran there for the guest',
	JSON.stringify(refused.after.map((entry) => entry.data)),
)

const samShares = await api('POST', '/api/runners/laptop/shared', { shared: true }, sam)
check(samShares.status === 403, 'only a runner’s owner shares it', JSON.stringify(samShares))
await api('POST', '/api/runners/laptop/shared', { shared: true })
check((await listed()).shared === true, 'the owner shares it with everyone in the house')

const shared = await samTries()
const answeredAll = await until(async () => {
	const thread = await view(id)
	const answers = thread.entries.filter((entry) => entry.data.answer).length
	return answers >= 4 && !['working', 'blocked'].includes(thread.status) && thread
}, 15000)
const replies = (answeredAll?.entries ?? [])
	.filter((entry) => entry.data.answer)
	.map((entry) => entry.data.body)
check(
	shared.message.status === 201 &&
		shared.mention.status === 201 &&
		shared.ran?.data.to?.length === 1 &&
		replies.some((body) => body.includes('from sam')) &&
		replies.some((body) => body.includes('sam’s task')) &&
		answeredAll.entries.some((entry) => entry.data.author === 'ada' && entry.data.answer),
	'shared, the guest’s message, task and @mention all run there',
	JSON.stringify({ shared, replies }),
)

await api('POST', '/api/runners/laptop/shared', { shared: false })
const private_ = await postEntry(id, 'again', 'echo/echo@laptop', sam)
check(private_.status === 403, 'kept to its owner again, it refuses the guest again')
done()
