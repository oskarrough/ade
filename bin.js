#!/usr/bin/env node
/** One executable; each program still owns its arguments. */
// Old Node can't parse the rest, so this stays first and in old syntax; the imports below are dynamic.
if (Number(process.versions.node.split('.')[0]) < 24) {
	console.error('arbe needs Node 24 or newer, and you have v' + process.versions.node + '.')
	process.exit(1)
}
async function main() {
	const { parseArgs } = await import('node:util')

	const args = process.argv.slice(2)
	if (args[0] === '--help' || args[0] === '-h') {
		console.log(`arbe                   start the server, with this folder as its runner
arbe --dir a --dir b   agents work in these folders instead; threads start in the first
arbe --no-runner       start the server without lending this machine as a runner
arbe link              on the house's machine: the link that opens it on your other devices,
                       or the one command to run first if nothing else can reach it yet
arbe runner …          connect this machine to a server (runner --help)
arbe house …           more houses on this machine, each its own: create, ls, start, stop (house --help)
arbe --house name …    any of these for that house rather than the machine's first; or ARBE_HOUSE
arbe <command> …       talk to a server: post, threads, read, update and the rest (post --help)
arbe --version         show the version and where this copy came from

Threads and the log live in $XDG_DATA_HOME/arbe (default ~/.local/share/arbe).
Settings and runner keys live in $XDG_CONFIG_HOME/arbe (default ~/.config/arbe).
A named house keeps both in its own folder, $XDG_DATA_HOME/arbe/houses/<name>.
PORT, HOST, DB_PATH and MODULES set the server; docs/server.md has the rest.`)
		return
	}
	if (args[0] === '--version' || args[0] === '-v') {
		const { copyAt, versionOf } = await import('./server/install.js')
		const copy = copyAt(import.meta.dirname)
		console.log(`arbe ${versionOf(copy)}, ${copy.what}`)
		return
	}
	// --house <name> means that house for the server, the CLI and a runner alike: its folder, its port. Given here, it
	// wins over an ARBE_SERVER the shell inherited, as an agent's does from its runner.
	const at = args.findIndex((arg) => arg === '--house' || arg.startsWith('--house='))
	if (at >= 0) {
		const inline = args[at].startsWith('--house=')
		process.env.ARBE_HOUSE = inline ? args[at].slice('--house='.length) : (args[at + 1] ?? '')
		args.splice(at, inline ? 1 : 2)
		process.argv.splice(2, Infinity, ...args)
		delete process.env.ARBE_SERVER
		if (!process.env.ARBE_HOUSE) {
			delete process.env.ARBE_HOUSE
			throw new Error('--house needs a name: arbe house ls lists them')
		}
	}
	if (process.env.ARBE_HOUSE && args[0] !== 'house') {
		const { existsSync } = await import('node:fs')
		const { houseDir } = await import('./server/modules.js')
		const dir = houseDir()
		if (dir && !existsSync(dir)) {
			const name = process.env.ARBE_HOUSE
			// so the log below goes to the first house's folder, not a new one under the mistyped name
			delete process.env.ARBE_HOUSE
			throw new Error(`there's no house called ${name} here; arbe house create ${name} makes one`)
		}
	}
	// Every start, the house's own after a crash or a restart included, and every command: a checkout brought up to a
	// commit with a new package would otherwise stop on importing it
	const { installed } = await import('./server/install.js')
	const failed = await installed(import.meta.dirname, 'start')
	if (failed) throw new Error(`arbe didn't start, since ${failed}`)
	if (args[0] === 'house') await import('./cli/house.js')
	else if (args[0] === 'runner' && args[1] !== 'rename') {
		process.argv.splice(2, 1)
		await import('./runner/runner.js')
	} else {
		// Skip CLI option values too: `--title runner post hi` still asks the CLI.
		const {
			positionals: [command],
		} = parseArgs({
			args,
			strict: false,
			allowPositionals: true,
			options: Object.fromEntries(
				['server', 'thread', 'to', 'thinking', 'dir', 'title', 'last', 'after'].map((name) => [
					name,
					{ type: 'string' },
				]),
			),
		})
		// The server takes no command, so any command is the CLI's, which says when it doesn't know one
		if (command) return void (await import('./cli/cli.js'))
		// and only its own flags, as its parser reads them: anything else is a typo or a newer arbe's, never a reason
		// to start a house
		try {
			parseArgs({
				args,
				options: { dir: { type: 'string', multiple: true }, 'no-runner': { type: 'boolean' } },
			})
		} catch (error) {
			console.error(`${error.message.split('. To specify')[0]}. See arbe --help.`)
			process.exitCode = 1
			return
		}
		await import('./server/server.js')
	}
}
await main().catch(async (error) => {
	const { errorLine } = await import('./lib/util.js')
	const { dataDir } = await import('./server/modules.js')
	const { appendFileSync } = await import('node:fs')
	const { inspect } = await import('node:util')
	try {
		const file = process.env.DB_PATH || `${dataDir()}/arbe.sqlite`
		appendFileSync(
			`${file.replace(/\.sqlite$/, '')}.log`,
			`${new Date().toISOString()} ${inspect(error)}\n`,
			{ mode: 0o600 },
		)
	} catch {
		/* A folder that refused the store may refuse its log too. */
	}
	console.error(errorLine(error))
	process.exit(1)
})
