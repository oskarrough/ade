import { spawn, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { getAgentDir } from '@earendil-works/pi-coding-agent'

/**
 * The box: git, node, pi, Claude Code and agy, and a firewall in front of Docker Desktop's ways back to this machine's
 * localhost (its whole 192.168.65.0/24: host.docker.internal, gateway.docker.internal and the proxy at
 * http.docker.internal:3128), where the house would take a request for its owner's. The runner and its agents run as `node` with every
 * capability dropped, so they can't take the firewall down.
 */
const dockerfile = String.raw`FROM node:24-slim
RUN apt-get update && apt-get install -y --no-install-recommends git curl ca-certificates iptables \
 && rm -rf /var/lib/apt/lists/* \
 && npm i -g --no-audit --no-fund npm@latest \
 && npm i -g --no-audit --no-fund @earendil-works/pi-coding-agent @anthropic-ai/claude-code \
 && curl -fsSL https://antigravity.google/cli/install.sh | bash -s -- --dir /usr/local/bin
COPY --chmod=755 <<'SH' /usr/local/bin/box
#!/bin/sh
set -e
# Root's own PATH: the agents' ~/.local/bin is in the volume they write
agents=$PATH
PATH=/usr/sbin:/usr/bin:/sbin:/bin
iptables -I OUTPUT -d 192.168.65.0/24 -j REJECT
# but its DNS server lives there too
for ns in $(sed -n 's/^nameserver \([0-9.]*\)$/\1/p' /etc/resolv.conf); do
  for proto in udp tcp; do iptables -I OUTPUT -d $ns -p $proto --dport 53 -j ACCEPT; done
done
for ip in $(getent ahosts host.docker.internal gateway.docker.internal http.docker.internal | cut -d' ' -f1 | sort -u); do
  case $ip in *:*) ip6tables -I OUTPUT -d $ip -j REJECT ;; *) iptables -I OUTPUT -d $ip -j REJECT ;; esac
done
exec setpriv --reuid=node --regid=node --init-groups --inh-caps=-all --bounding-set=-all env HOME=/home/node PATH="$agents" "$@"
SH
ENV PATH=/home/node/.local/bin:$PATH
WORKDIR /home/node
ENTRYPOINT ["box"]
`
const image = 'arbe-runner'

/** `docker run` for this runner's box: its home a volume of its own, so logins and extensions outlast it */
const run = (name, ...more) => [
	'run',
	'--rm',
	'--cap-add',
	'NET_ADMIN',
	'-v',
	`arbe-runner-${name}:/home/node`,
	...more,
]
const docker = (args, options = {}) => spawnSync('docker', args, { encoding: 'utf8', ...options })

/** pi packages from npm or git that this machine's pi has and the box's doesn't */
function missingPackages(name) {
	const listed = (text) => {
		try {
			return (JSON.parse(text).packages ?? []).map((item) => item.source ?? item)
		} catch {
			return []
		}
	}
	let here = []
	try {
		here = listed(readFileSync(path.join(getAgentDir(), 'settings.json'), 'utf8'))
	} catch {}
	const there = listed(
		docker([...run(name, image), 'cat', '/home/node/.pi/agent/settings.json']).stdout,
	)
	return here.filter((source) => /^(npm:|git:|https?:)/.test(source) && !there.includes(source))
}

/**
 * Runs this runner in a Docker box instead: the folders mounted at their own paths, its own logins, and the house
 * reached over the network with this runner's key, never through this machine's localhost. Answers its exit code.
 */
export async function box({ server, name, key, dirs, flags }) {
	if (docker(['info'], { stdio: 'ignore' }).status !== 0)
		return say("Docker isn't running here. Start it, then run this again.")
	console.log(`Building ${name}'s box (a few minutes the first time)…`)
	const built = docker(['build', '-q', '-t', image, '-'], { input: dockerfile })
	if (built.status !== 0) return say(`Building the box failed:\n${built.stderr}`)

	const packages = missingPackages(name)
	if (packages.length)
		console.log(
			`Adding your pi extensions: ${packages.map((source) => source.replace(/^npm:/, '').split('/').at(-1)).join(', ')}`,
		)
	for (const source of packages) {
		const added = docker([...run(name, image), 'pi', 'install', source])
		if (added.status !== 0)
			console.log(`  couldn't add ${source}: ${added.stderr.trim().split('\n').at(-1)}`)
	}

	const logins = docker([
		...run(name, image),
		'sh',
		'-c',
		"grep -q '\"' ~/.pi/agent/auth.json 2>/dev/null || test -s ~/.claude/.credentials.json",
	])
	if (logins.status !== 0)
		return say(
			[
				'',
				`${name}'s box needs a model login. Run this, type /login, pick one, then quit:`,
				'',
				`  docker ${['run', '-it', ...run(name, image, 'pi').slice(1)].join(' ')}`,
				'',
				`For Claude Code, put claude in place of pi at the end. Then start ${name} again.`,
				`Anyone using ${name} spends that login.`,
			].join('\n'),
		)

	console.log(`Starting ${name} in its box…`)
	const container = `arbe-runner-${name}`
	const child = spawn(
		'docker',
		[
			...run(name, '--init', '--name', container, '--hostname', `${name}-box`),
			...dirs.flatMap((dir) => ['-v', `${dir}:${dir}`]),
			'-e',
			'ARBE_KEY',
			image,
			'sh',
			'-c',
			// connect-runner's steps, without its advice for a machine you'd run it on by hand
			String.raw`set -e; server=$1; name=$2; shift 2
mkdir -p ~/.config/arbe ~/.local/share/arbe
(umask 077 && printf %s "$ARBE_KEY" > ~/.config/arbe/key.$name)
curl -fsSL "$server/runner/updater.js" -o ~/.local/share/arbe/runner-updater.js
exec node ~/.local/share/arbe/runner-updater.js "$server" --name "$name" --key-file ~/.config/arbe/key.$name "$@"`,
			'box',
			server,
			name,
			...dirs.flatMap((dir) => ['--dir', dir]),
			...flags,
		],
		{ stdio: 'inherit', env: { ...process.env, ARBE_KEY: key } },
	)
	// Stopping this stops the box, which goes with it
	for (const signal of ['SIGINT', 'SIGTERM'])
		process.on(signal, () => docker(['stop', '-t', '5', container], { stdio: 'ignore' }))
	return new Promise((resolve) => child.on('exit', (code) => resolve(code ?? 0)))
}

function say(message) {
	console.log(message)
	return 1
}
