/** A checkout's server says how far behind origin/main it is as last fetched, and since when, from its own files; one
 * with commits of its own past main claims nothing */
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readdirSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import { api, check, db, done, kill, repo, server } from './lib.js'

const checkout = path.join(path.dirname(db), 'checkout')
mkdirSync(checkout)
for (const f of readdirSync(repo).filter((f) => /\.(js|json)$/.test(f)))
	cpSync(path.join(repo, f), path.join(checkout, f))
for (const d of ['server', 'runner', 'cli', 'lib', 'client', 'modules', 'scripts'])
	cpSync(path.join(repo, d), path.join(checkout, d), { recursive: true })
symlinkSync(path.join(repo, 'node_modules'), path.join(checkout, 'node_modules'))
const git = (...args) =>
	execFileSync('git', ['-C', checkout, '-c', 'user.name=a', '-c', 'user.email=a@a', ...args], {
		encoding: 'utf8',
	}).trim()
git('init', '-q')
git('add', '-A')
git('commit', '-qm', 'here')
// A fetch that found one commit more on main
git('commit', '-q', '--allow-empty', '-m', 'on main')
git('update-ref', '--create-reflog', '-m', 'fetch', 'refs/remotes/origin/main', 'HEAD')
git('reset', '-q', '--hard', 'HEAD~1')

let srv = await server({}, { file: path.join(checkout, 'server', 'server.js') })
const behind = (await api('GET', '/api/server')).json.checkout
check(
	behind?.behind === 1 && behind.at > Date.now() - 600_000,
	'a checkout one commit behind origin/main says so, and when it last fetched',
	JSON.stringify(behind),
)
const started = git('rev-parse', 'HEAD')
git('commit', '-q', '--allow-empty', '-m', 'its own')
const head = git('rev-parse', 'HEAD')
const moved = (await api('GET', '/api/server')).json
check(
	moved.startedCommit === started && moved.commit === head,
	'moving the checkout leaves the running house on its starting commit',
)
await kill(srv)

srv = await server({}, { file: path.join(checkout, 'server', 'server.js') })
const { startedCommit, checkout: own } = (await api('GET', '/api/server')).json
check(startedCommit === head, 'the restarted house reports the new starting commit')
check(own === null, 'one with a commit of its own past main claims nothing', JSON.stringify(own))
await kill(srv)
done()
