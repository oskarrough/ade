/** On a machine without a screen, the owner gets in from another device without editing a URL: `arbe link`, and the
 * server as it starts, give the owner link at the address `tailscale serve` gives the house, a Tailscale Service's before the machine's, or the command that
 * makes one, with the step before it when Tailscale won't let this user change Serve */
import { execFile } from 'node:child_process'
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { base, check, db, done, kill, repo, server, servePort, until } from './lib.js'

// A `tailscale` that's up, with MagicDNS and HTTPS on, serves whatever serve.json beside it says, and has the
// operator prefs.json names
const bin = path.join(path.dirname(db), 'bin')
mkdirSync(bin)
writeFileSync(
	path.join(bin, 'tailscale'),
	`#!/bin/sh
case "$1 $2" in
"serve status") cat "${bin}/serve.json" 2>/dev/null || echo '{}' ;;
"debug prefs") cat "${bin}/prefs.json" ;;
"status --json") echo '{"BackendState":"Running","CurrentTailnet":{"MagicDNSEnabled":true},"CertDomains":["box.tail1.ts.net"]}' ;;
*) exit 1 ;;
esac
`,
)
chmodSync(path.join(bin, 'tailscale'), 0o755)
const operator = (user) =>
	writeFileSync(path.join(bin, 'prefs.json'), JSON.stringify({ OperatorUser: user }))
operator(os.userInfo().username)
const env = { PATH: `${bin}:${process.env.PATH}` }

const link = async () =>
	(
		await promisify(execFile)(process.execPath, ['bin.js', '--server', base, 'link'], {
			cwd: repo,
			timeout: 8000,
		})
	).stdout
/** What the server printed for another device, once it has */
const said = (srv) =>
	until(() => Promise.resolve(/^ +(?:open|reach) +(.*)$/m.exec(srv.printed)?.[1]))

let srv = await server(env)
const ownerKey = readFileSync(path.join(path.dirname(db), 'owner.key'), 'utf8').trim()
const fix = `Run \`tailscale serve --bg ${servePort}\` here.`
{
	const printed = await link()
	check(
		printed.startsWith(`${base}/#key=${ownerKey}\n`) && printed.includes(fix),
		'unserved, `arbe link` gives the localhost link and the command that lets other devices in',
		printed,
	)
	const line = await said(srv)
	check(line?.endsWith(fix) && !line.includes('#key='), 'so does the server as it starts', line)
}

// On Linux only root and the operator change Serve; anyone else's `tailscale serve` is refused
if (process.platform === 'linux' && process.getuid?.() !== 0) {
	operator('')
	const printed = await link()
	check(
		printed.includes(
			`Tailscale lets only root and its operator change Serve: run \`sudo tailscale set --operator=$USER\` once, then \`tailscale serve --bg ${servePort}\`.`,
		),
		'when this user isn’t Tailscale’s operator, the fix names that first',
		printed,
	)
	operator(os.userInfo().username)
}

writeFileSync(
	path.join(bin, 'serve.json'),
	JSON.stringify({
		TCP: { 443: { HTTPS: true } },
		Web: {
			'box.tail1.ts.net:443': { Handlers: { '/': { Proxy: `http://127.0.0.1:${servePort}` } } },
		},
	}),
)
check(
	(await link()) ===
		`https://box.tail1.ts.net/#key=${ownerKey}\nOn this machine: ${base}/#key=${ownerKey}\n`,
	'served, `arbe link` gives the link at Serve’s address, then the localhost one',
)

// A Tailscale Service proxying to the house has a name of its own, which beats the machine's
const web = (host) => ({
	TCP: { 443: { HTTPS: true } },
	Web: { [`${host}:443`]: { Handlers: { '/': { Proxy: `http://127.0.0.1:${servePort}` } } } },
})
writeFileSync(
	path.join(bin, 'serve.json'),
	JSON.stringify({
		...web('box.tail1.ts.net'),
		Services: { 'svc:arbe': web('arbe.tail1.ts.net') },
	}),
)
check(
	(await link()) ===
		`https://arbe.tail1.ts.net/#key=${ownerKey}\nOn this machine: ${base}/#key=${ownerKey}\n`,
	'served through a Tailscale Service, `arbe link` gives the link at the Service’s address',
)

await kill(srv)
srv = await server(env)
const line = await said(srv)
check(
	line === `https://arbe.tail1.ts.net/#key=${ownerKey}`,
	'and the server prints it as it starts',
	line,
)

done()
