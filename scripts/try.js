/** A scratch arbe to click through: its own store and port, a real runner `bot` with a scripted echo model, and one thread it has already answered.
 * The bots and director modules are on, with three bots, bot1, bot2 and bot3, that answer at once, each naming itself, its
 * persona and what it was shown last, so who answered and what they saw read off the reply. Send to one by name (`--to bot1`).
 * The director picks too: in a thread of bots, a message naming no one goes to whoever's persona it mentions (review,
 * engineer, design), else nobody.
 * `node scripts/try.js --detach` starts it in the background and returns once it's up, printing its address; `node scripts/try.js stop`,
 * from the same folder, stops it. In the foreground, `node scripts/try.js` stops on Ctrl-C. Every server it starts goes with it.
 * The bot's model, echo/try, thinks, writes, reads, edits and runs a command in its folder, then answers in markdown.
 * A message with "send" in it makes it send a message to a new thread too, or to a bot it names; "slow" makes the command take five seconds, to watch live work, and passes on to the thread it posts to.
 * With inbox on, a message starting "ask " makes it ask you the rest with `ask_person`.
 * Everything the server and runner print goes in server.log where it starts, each line stamped with the time. */
import { spawn } from 'node:child_process'
import { existsSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

/** Where a detached one keeps its pid and what it printed: the folder it starts in, as server.log */
const PID = path.join(process.cwd(), 'try.pid')
const OUT = path.join(process.cwd(), 'try.out')
const fail = (text) => {
	console.error(text)
	process.exit(1)
}
const alive = (pid) => {
	try {
		return process.kill(pid, 0)
	} catch {
		return false
	}
}

if (process.argv[2] === 'stop') {
	const pid = existsSync(PID) ? Number(readFileSync(PID, 'utf8')) : 0
	if (!pid || !alive(pid)) {
		rmSync(PID, { force: true })
		console.log(`no scratch house runs from ${process.cwd()}`)
		process.exit(0)
	}
	process.kill(pid, 'SIGTERM')
	for (let tries = 0; alive(pid) && tries < 100; tries++) await sleep(100)
	if (alive(pid)) {
		fail(`It's still running after 10 seconds: pid ${pid}`)
	}
	rmSync(PID, { force: true })
	rmSync(OUT, { force: true })
	console.log('stopped')
	process.exit(0)
}

if (process.argv.includes('--detach')) {
	if (existsSync(PID) && alive(Number(readFileSync(PID, 'utf8'))))
		fail('One already runs from here: node scripts/try.js stop first')
	const out = openSync(OUT, 'w')
	const child = spawn(
		process.execPath,
		[process.argv[1], ...process.argv.slice(2).filter((arg) => arg !== '--detach')],
		{ detached: true, stdio: ['ignore', out, out] },
	)
	let ended = false
	child.on('exit', () => (ended = true))
	for (let tries = 0; tries < 600; tries++) {
		const printed = readFileSync(OUT, 'utf8')
		if (/^stop: /m.test(printed)) {
			writeFileSync(PID, String(child.pid))
			child.unref()
			console.log(printed.replace(/^stop: .*$/m, 'stop: node scripts/try.js stop'))
			process.exit(0)
		}
		if (ended) {
			fail(`${printed}\nIt stopped before it was up; its log is server.log here`)
		}
		await sleep(100)
	}
	child.kill('SIGTERM')
	fail("It wasn't up after a minute; its log is server.log here")
}

// Its ports are set once the server starts, so they're read from the module then, not copied now
const lib = await import('../examples/lib.js')
const { api, logTo, runner, server, shellEnv } = lib
const { personas } = await import('./echo.js')

// No scratch run reaches a paid model: the provider keys in your shell stay out of the server and runner it starts
for (const name of Object.keys(process.env))
	if (/_API_KEY$|_TOKEN(_FILE)?$|^(ANTHROPIC|AWS|AZURE|GOOGLE|GCLOUD)_/.test(name))
		delete process.env[name]

// MODULES=+web-search layers changes on top of this script's own modules.
const modules = ['+bots,+director', shellEnv.MODULES].filter(Boolean).join(',')
logTo(path.join(process.cwd(), 'server.log'))
await server({ MODULES: modules, DIRECTOR_MODEL: 'echo/try@bot' })
await runner('bot', {
	dir: process.cwd(),
	env: { MODULES: modules },
})

for (const name of Object.keys(personas))
	await api('POST', '/api/bots', {
		name,
		to: 'echo/try@bot',
		instructions: `You are ${personas[name]}.`,
	})
const { json: thread } = await api('POST', '/api/threads', { title: 'try me' })
await api('POST', `/api/threads/${thread.id}/entries`, {
	body: 'look around',
	to: { runner: 'bot', model: 'echo/try' },
})

console.log(`arbe at ${lib.base}/?thread=${thread.id}
serve http://127.0.0.1:${lib.servePort} (people come in with an invite’s key)${lib.hookPort ? `\nhooks http://127.0.0.1:${lib.hookPort}/hooks/<task id> (outside events, with hooks on)` : ''}
the bot works in ${process.cwd()}; send to echo/try@bot, "send" or "slow" in a message for more
bots: ${Object.keys(personas).join(', ')}; from a terminal: export ARBE_SERVER=${lib.base}; node bin.js send --to bot1 hi
stop: kill ${process.pid}`)
