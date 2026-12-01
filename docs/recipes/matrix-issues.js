/**
 * arbe with its Matrix bridge, set up so that each Matrix thread where the bot is mentioned is one GitHub issue: mention
 * the bot in a Matrix room and an agent files a one-line issue, answering in a Matrix thread; ask again in that thread
 * and it comments on the same issue.
 *
 * 1. Make the bot a Matrix account and invite it to an unencrypted room; modules/matrix.js says how to get its token.
 * 2. Write `.env` beside this file: `MATRIX_TOKEN`, `MATRIX_ROOMS`, `MATRIX_USERS` (who may mention it), and `REPO`, a
 *    checkout where `gh` is logged in. `MODEL` defaults to `openai-codex/gpt-6-luna`, a cheap one.
 * 3. `node docs/recipes/matrix-issues.js`, and watch at http://127.0.0.1:3009. Its threads live in
 *    `$XDG_DATA_HOME/arbe/matrix-issues.sqlite`.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import os from 'node:os'
import { dataDir } from '../../server/modules.js'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '../..')
const dotenv = path.join(import.meta.dirname, '.env')
if (existsSync(dotenv)) process.loadEnvFile(dotenv)
const { REPO, MODEL = 'openai-codex/gpt-6-luna', PORT = '3009' } = process.env
const repo = REPO && path.resolve(REPO.replace(/^~(?=\/|$)/, os.homedir()))
if (!repo || !existsSync(repo))
	throw new Error(`Set REPO in ${dotenv} to a local GitHub checkout where \`gh\` is logged in`)

const env = {
	...process.env,
	PORT,
	DB_PATH: path.join(dataDir(), 'matrix-issues.sqlite'),
	MODULES: '+matrix',
	MATRIX_AGENT: `${MODEL}@issues`,
	MATRIX_BRIEF:
		'Each Matrix thread is one GitHub issue. The first time you are asked here, file what they report: ' +
		'`gh issue create --title "<what they report, in your own words>" --body-file -`, the body on stdin from a quoted heredoc: their words quoted with `> `, ' +
		'and answer with its link. ' +
		"When asked again, add what they say to that issue with `gh issue comment --body-file -` the same way, and answer with the comment's link.",
}
const run = (file, args = []) =>
	spawn(process.execPath, [path.join(root, file), ...args], { env, stdio: 'inherit' })
run('bin.js')
run('bin.js', ['runner', '--server', `http://127.0.0.1:${PORT}`, '--name', 'issues', '--dir', repo])
