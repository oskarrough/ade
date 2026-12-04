/**
 * MODULES=+check, as by default: a scheduled task checks automatically, as the agent the run asks, with its tools and no model.
 * Quiet, the run asks no one and is kept as checked; `post` asks, with what it found beside the instructions; `keep`
 * carries its state to the next check, across a restart; `done` ends the task; it can't schedule. A check that fails
 * three times running pauses its task and tells its agent why and how to resume. Run now asks without checking.
 *
 * post, done and keep are Code Mode globals that pi-durable marks internal: this example is what tells an upgrade that
 * broke them.
 */
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import {
	answered,
	api,
	check,
	createThread,
	dir,
	done,
	hookPort,
	kill,
	postEntry,
	say,
	scriptedRunner,
	server,
	text,
	until,
	view,
} from './lib.js'

const env = { MODULES: '+check,+hooks' }
let srv = await server(env)
await scriptedRunner('laptop', (request) => {
	const last = request.messages.findLast((m) => m.role !== 'system')
	return say(`got: ${text(last)}`)
})
const id = await createThread('builds')
await postEntry(id, 'hello', 'echo/echo@laptop')
await answered(id)

const SCRIPT = String.raw`
const n = (input.state ?? 0) + 1
keep(n)
let refused = ''
try {
	await tools.schedule({ instructions: 'again', in: '5m' })
} catch (error) {
	refused = error.message
}
console.log('run', n, 'after', input.runs, refused)
if (n === 2 && input.runs === 1) post('build ' + (await tools.bash({ command: 'cat build' })).output.trim())
if (n === 3) done()
`
const made = await api('POST', '/api/schedule', {
	instructions: 'look at the build',
	thread: id,
	on: 'hook',
	count: 5,
	check: SCRIPT,
})
const task = made.json.id
const listed = async (one = task) =>
	(await api('GET', '/api/schedule')).json.find((each) => each.id === one)
const runs = async (one = task) => (await listed(one))?.runs ?? []
const posts = async () => (await view(id)).entries.filter((entry) => entry.data.scheduledTask)
check(
	made.status === 201 && (await until(listed))?.check === SCRIPT.trim(),
	'a person sets a task with a check, and the list shows it',
	JSON.stringify(made.json),
)

const event = async (task, body) => {
	const { json } = await api('GET', `/api/threads/${id}/hooks?task=${task}`)
	const response = await fetch(`http://127.0.0.1:${hookPort}/hooks/${task}`, {
		method: 'POST',
		headers: { Authorization: `Bearer ${json.secret}` },
		body,
	})
	if (!response.ok) throw new Error(await response.text())
}

await event(task, 'first build')
const quiet = await until(async () => (await runs()).at(-1)?.checked && (await runs()).at(-1))
check(
	quiet.checked === 1 &&
		quiet.output.includes('run 1 after 0') &&
		quiet.output.includes("A check can't schedule tasks") &&
		(await posts()).length === 0,
	"quiet, the check asks no one and its run keeps what it printed; it can't schedule",
	JSON.stringify(quiet),
)

writeFileSync(path.join(dir, 'build'), 'red')
await api('POST', '/api/schedule', { run: task })
const manual = await until(async () => {
	const task = await listed()
	return task?.ran === 2 && task
})
const [asked] = await posts()
check(
	asked?.data.body === 'look at the build' &&
		asked.data.checked === undefined &&
		manual.runs.at(-1)?.entry === asked.id,
	'Run now asks without checking and counts as one run',
	JSON.stringify({ asked, run: manual.runs.at(-1) }),
)
await answered(id, 2)

await event(task, 'second build')
const posted = await until(async () => (await posts()).find((entry) => entry.data.checked))
const read = await until(async () =>
	(await view(id)).entries.find(
		(entry) => entry.data.answer && entry.data.body.includes('<check-found>'),
	),
)
check(
	posted.data.body === 'look at the build' &&
		posted.data.checked === 'build red' &&
		read.data.body.includes('build red') &&
		(await runs()).at(-1).thread === id,
	'post asks, with what the check found on the runner beside the instructions',
	JSON.stringify({ posted, read: read?.data.body }),
)

await kill(srv, 'SIGKILL')
srv = await server(env)
await until(listed)
await event(task, 'third build')
const ended = await until(async () =>
	(await api('GET', `/api/threads/${id}/trail`)).json.find(
		(step) => step.task === task && step.kind === 'ended',
	),
)
check(
	(await posts()).length === 2 && ended.why === 'its check said done',
	'what it kept survives a restart, and done ends the task',
	JSON.stringify(ended),
)

const failing = (
	await api('POST', '/api/schedule', {
		instructions: 'watch the build server',
		thread: id,
		on: 'hook',
		check: "throw new Error('no build server')",
	})
).json.id
for (let tries = 1; tries <= 3; tries++) {
	await event(failing, `failed build ${tries}`)
	await until(async () => (await runs(failing)).length === tries)
}
const stopped = await until(async () => (await listed(failing))?.paused && (await listed(failing)))
check(
	stopped.runs.every((run) => run.failed?.includes('no build server')) &&
		stopped.note.includes('its check failed 3 times') &&
		(await posts()).length === 2,
	'a check that fails three times running pauses its task, saying why',
	JSON.stringify(stopped),
)

const notice = await until(async () =>
	(await view(id)).entries.find(({ data }) => data.answer && data.body.includes('no build server')),
)
check(
	stopped.pausedByFailure &&
		notice?.data.body.includes(String(failing)) &&
		notice.data.body.includes(stopped.instructions) &&
		/resume/i.test(notice.data.body) &&
		(await view(id)).entries.filter(
			({ data }) => !data.answer && data.checked?.includes('no build server'),
		).length === 1,
	'one message tells the agent which task paused, the last error and how to resume it',
	notice?.data.body,
)
await api('POST', '/api/schedule', { resume: failing })
const resumed = await until(async () => {
	const task = await listed(failing)
	return task && !task.paused && task
})
check(resumed && !resumed.pausedByFailure && !resumed.note, 'resuming clears the failure pause')

// Two fresh failures after resume, then the third check runs past the task's end time.
for (let tries = 1; tries <= 2; tries++) {
	await event(failing, `after resume ${tries}`)
	await until(async () => (await runs(failing)).length === 3 + tries)
}
await api('POST', '/api/schedule', {
	edit: failing,
	on: 'hook',
	until: '3s',
	check: `await tools.bash({ command: 'sleep 3' }); throw new Error('deadline passed')`,
})
await until(async () => (await listed(failing))?.schedule.until)
await event(failing, 'last check')
const trail = await until(async () => {
	const steps = (await api('GET', `/api/threads/${id}/trail`)).json.filter(
		(step) => step.task === failing,
	)
	return steps.some((step) => step.kind === 'ended') && steps
})
check(
	trail?.some((step) => step.kind === 'checked' && step.failed === 'deadline passed') &&
		trail.filter((step) => step.kind === 'task-paused').length === 1 &&
		!(await view(id)).entries.some(({ data }) => data.checked === 'deadline passed'),
	'a task that expires during the third failed check ends without another pause notice',
)

const refused = await api('POST', '/api/schedule', {
	instructions: 'x',
	to: { runner: 'laptop', model: 'echo/echo' },
	every: '1h',
	check: 'post("hi")',
})
check(
	refused.status === 400 && /no agent to check as/.test(refused.json.error),
	'a task that starts a new thread each run has no agent to check as, so no check',
	JSON.stringify(refused.json),
)
done()
