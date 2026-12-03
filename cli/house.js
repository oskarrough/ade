/** `arbe house`: the houses on this machine, each its own server, store, settings and keys in a folder of its own */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { dataDir, houseDir, houseName, housesDir, whereHouse } from '../server/modules.js'
import { errorLine, serveLine } from '../lib/util.js'

const usage = `arbe house <command>

  A machine can run several houses side by side, each with its own threads, settings, invites and
  runners. The first is the one plain \`arbe\` starts; the others have names. Any arbe command takes
  --house <name>, or ARBE_HOUSE, to mean that one: \`arbe --house team-a\` starts it in this terminal,
  \`arbe link --house team-a\` brings you in.

  create <name>             a new house: its folder, and the two ports it keeps (lowercase, digits, dashes)
  ls                        every house here: whether it's up, where, and its folder
  start <name> [options]    start it in the background, with \`arbe\`'s options (--no-runner, --dir);
                            what it prints goes to arbe.log in its folder
  stop <name>               stop it, as Ctrl-C would`

const [command, name, ...rest] = process.argv.slice(3)
const tilde = (dir) => (dir.startsWith(os.homedir()) ? `~${dir.slice(os.homedir().length)}` : dir)

/** Folder, store and where it listens of the house that name means; 'default' is the machine's first */
function house(called = 'default') {
	const env = { ...process.env, ARBE_HOUSE: called }
	const dir = called === 'default' ? defaultDir() : houseDir(called)
	return { name: called, dir, env, store: path.join(dir, 'arbe.sqlite') }
}
const defaultDir = () => {
	const was = process.env.ARBE_HOUSE
	delete process.env.ARBE_HOUSE
	try {
		return dataDir()
	} finally {
		if (was !== undefined) process.env.ARBE_HOUSE = was
	}
}
const alive = (pid) => {
	try {
		return Boolean(pid) && process.kill(pid, 0)
	} catch (error) {
		return error.code === 'EPERM'
	}
}
/** The pid serving its store, from the lock the server keeps beside it, or 0 */
const serving = (store) => {
	const pid = Number(existsSync(`${store}.lock`) && readFileSync(`${store}.lock`, 'utf8'))
	return alive(pid) ? pid : 0
}
const free = (port) =>
	new Promise((resolve) => {
		const probe = net.createServer().once('error', () => resolve(false))
		probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)))
	})
const named = () => {
	if (!name) throw new Error(`which house? arbe house ${command} <name>`)
	if (!houseName.test(name))
		throw new Error(`${name} isn't a house name: lowercase letters, digits and dashes`)
	if (name !== 'default' && !existsSync(houseDir(name)))
		throw new Error(`there's no house called ${name} here; arbe house create ${name} makes one`)
	return house(name)
}
const all = () => [
	house(),
	...(existsSync(housesDir())
		? readdirSync(housesDir(), { withFileTypes: true })
				.filter((entry) => entry.isDirectory() && houseName.test(entry.name))
				.map((entry) => house(entry.name))
		: []),
]

const commands = {
	async create() {
		if (!name) throw new Error('arbe house create <name>')
		if (!houseName.test(name) || name === 'default')
			throw new Error(`${name} can't be a house's name: lowercase letters, digits and dashes`)
		const dir = houseDir(name)
		if (existsSync(dir)) throw new Error(`there's a house called ${name} already, in ${tilde(dir)}`)
		// Ports by tens from 3100, none another house keeps, so each keeps its own across restarts
		const taken = new Set(
			all().flatMap(({ store }) => Object.values(whereHouse(store)).filter(Number.isInteger)),
		)
		let port = 3100
		while (taken.has(port) || taken.has(port + 1) || !(await free(port)) || !(await free(port + 1)))
			port += 10
		mkdirSync(dir, { recursive: true, mode: 0o700 })
		writeFileSync(path.join(dir, 'ports.json'), JSON.stringify({ port, servePort: port + 1 }))
		console.log(`${name}  http://127.0.0.1:${port}  (serve ${port + 1})
  folder   ${tilde(dir)}
  start    arbe house start ${name} --no-runner, or arbe --house ${name} to keep it in this terminal
  then     arbe link --house ${name} brings you in; ${serveLine(port + 1, name)} shares it`)
	},
	async ls() {
		for (const one of all()) {
			const { port } = whereHouse(one.store)
			const pid = serving(one.store)
			console.log(
				`${one.name.padEnd(16)} ${(pid ? 'up' : 'down').padEnd(5)} ${(port ? `http://127.0.0.1:${port}` : '').padEnd(23)} ${tilde(one.dir)}`,
			)
		}
	},
	async start() {
		const one = named()
		const pid = serving(one.store)
		if (pid) throw new Error(`${one.name} is up already, process ${pid}`)
		const child = spawn(
			process.execPath,
			[path.join(import.meta.dirname, '..', 'bin.js'), ...rest],
			{
				detached: true,
				stdio: 'ignore',
				env: one.env,
			},
		)
		child.unref()
		// Up once it writes where it listens; a server that stops first left its reason in the log
		const began = Date.now()
		while (Date.now() - began < 30_000) {
			await new Promise((resolve) => setTimeout(resolve, 200))
			const where = whereHouse(one.store)
			if (where.pid === child.pid) {
				console.log(`${one.name} is up at http://127.0.0.1:${where.port}, process ${child.pid}`)
				return
			}
			if (!alive(child.pid))
				throw new Error(
					`${one.name} stopped as it started; see ${tilde(path.join(one.dir, 'arbe.log'))}`,
				)
		}
		throw new Error(
			`${one.name} hasn't come up in 30s; see ${tilde(path.join(one.dir, 'arbe.log'))}`,
		)
	},
	async stop() {
		const one = named()
		const pid = serving(one.store)
		if (!pid) return console.log(`${one.name} isn't running`)
		process.kill(pid, 'SIGTERM')
		const began = Date.now()
		while (alive(pid)) {
			if (Date.now() - began > 30_000)
				throw new Error(`${one.name} is still stopping, process ${pid}`)
			await new Promise((resolve) => setTimeout(resolve, 100))
		}
		console.log(`${one.name} stopped`)
	},
}

if (!command || command === '--help' || command === '-h' || !(command in commands)) {
	console.log(usage)
	if (command && !['--help', '-h'].includes(command)) process.exitCode = 1
} else
	await commands[command]().catch((error) => {
		console.error(errorLine(error))
		process.exitCode = 1
	})
