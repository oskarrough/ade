import { spawn, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { getAgentDir } from '@earendil-works/pi-coding-agent'

/**
 * The box: git, gh, node, pi, Claude Code, Codex, agy, agent-browser with a headless Chrome, and portless, and a firewall in
 * front of Docker Desktop's ways back to this machine's localhost (its whole 192.168.65.0/24: host.docker.internal, gateway.docker.internal and the proxy at
 * http.docker.internal:3128), where the house would take a request for its owner's. The runner and its agents run as `node` with every
 * capability dropped, so they can't take the firewall down. npm skips install scripts, so Claude Code's, which puts its
 * native binary in place, runs by hand. agent-browser's Chrome goes in /opt, outside root's home, where `node` can run it;
 * it and portless have a layer of their own, after the slow ones, so changing the script below still rebuilds in seconds.
 */
const dockerfile = String.raw`FROM node:24-slim
RUN apt-get update && apt-get install -y --no-install-recommends git curl ca-certificates iptables procps \
 && rm -rf /var/lib/apt/lists/* \
 && npm i -g --no-audit --no-fund npm@latest \
 && npm i -g --no-audit --no-fund @earendil-works/pi-coding-agent @anthropic-ai/claude-code @openai/codex \
 && cd /usr/local/lib/node_modules/@anthropic-ai/claude-code && node install.cjs && cd / \
 && curl -fsSL https://antigravity.google/cli/install.sh | bash -s -- --dir /usr/local/bin
RUN curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /usr/share/keyrings/githubcli.gpg \
 && echo "deb [signed-by=/usr/share/keyrings/githubcli.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list \
 && apt-get update && apt-get install -y --no-install-recommends gh \
 && rm -rf /var/lib/apt/lists/*
RUN npm i -g --no-audit --no-fund --cache /tmp/npm agent-browser portless \
 && HOME=/opt/agent-browser agent-browser install --with-deps \
 && ln -s /opt/agent-browser/.agent-browser/browsers/chrome-*/chrome /usr/local/bin/chrome \
 && rm -rf /var/lib/apt/lists/* /tmp/npm
ENV AGENT_BROWSER_EXECUTABLE_PATH=/usr/local/bin/chrome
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
/** A look into the box's home that reaches nothing, so it needs no firewall and no capabilities */
const peek = (name, command, input) =>
	docker(
		[
			'run',
			'-i',
			'--rm',
			'--network',
			'none',
			'--cap-drop',
			'ALL',
			'--user',
			'node',
			'--entrypoint',
			'sh',
			'-v',
			`arbe-runner-${name}:/home/node`,
			image,
			'-c',
			command,
		],
		{ input: input ?? '' },
	)
const docker = (args, options = {}) => spawnSync('docker', args, { encoding: 'utf8', ...options })

function piSettings(name = undefined) {
	try {
		return JSON.parse(
			name === undefined
				? readFileSync(path.join(getAgentDir(), 'settings.json'), 'utf8')
				: peek(name, 'cat ~/.pi/agent/settings.json 2>/dev/null || echo {}').stdout,
		)
	} catch {
		return undefined
	}
}

function packageSources(settings) {
	try {
		return (settings?.packages ?? []).map((item) => item.source ?? item)
	} catch {
		return []
	}
}

function carryDefaults(name) {
	const here = piSettings() ?? {}
	const there = piSettings(name)
	if (!there) return
	const missing = [
		'defaultProvider',
		'defaultModel',
		'defaultThinkingLevel',
		'enabledModels',
	].filter((key) => here[key] !== undefined && there[key] === undefined)
	if (!missing.length) return
	for (const key of missing) there[key] = here[key]
	peek(
		name,
		'mkdir -p ~/.pi/agent && cat > ~/.pi/agent/settings.json',
		JSON.stringify(there, null, 2),
	)
}

/** The box built, with this machine's pi extensions added to its home; false, and said why, when it can't be */
function ready(name) {
	if (docker(['info'], { stdio: 'ignore' }).status !== 0) {
		console.log("Docker isn't running here. Start it, then run this again.")
		return false
	}
	const first = docker(['image', 'inspect', image], { stdio: 'ignore' }).status !== 0
	console.log(first ? 'Building the box, a few minutes the first time…' : 'Building the box…')
	const built = docker(['build', '-q', '-t', image, '-'], { input: dockerfile })
	if (built.status !== 0) {
		console.log(`Building the box failed:\n${built.stderr}`)
		return false
	}

	const there = packageSources(piSettings(name))
	const packages = packageSources(piSettings()).filter(
		(source) => /^(npm:|git:|https?:)/.test(source) && !there.includes(source),
	)
	if (packages.length)
		console.log(
			`Adding your pi extensions: ${packages.map((source) => source.replace(/^npm:/, '').split('/').at(-1)).join(', ')}`,
		)
	for (const source of packages) {
		const added = docker([...run(name, image), 'pi', 'install', source])
		if (added.status !== 0)
			console.log(`  couldn't add ${source}: ${added.stderr.trim().split('\n').at(-1)}`)
	}
	carryDefaults(name)

	return true
}

/** A shell in the box's home, as `arbe runner --docker --login`, to sign in to its models and GitHub. Answers its exit code. */
export function boxLogin(name) {
	if (!ready(name)) return 1
	console.log(
		[
			'',
			`This is ${name}'s box, with its own home. Sign in to any of these, skip the rest:`,
			'',
			'  claude                     Claude Code, with your subscription',
			'  codex login --device-auth  Codex, with your ChatGPT plan',
			'  agy                        Antigravity, with your Google account',
			'  pi                         then /login, to connect pi to them or to another provider',
			'',
			'To push to GitHub, best with a fine-grained token for just the repo (github.com/settings/personal-access-tokens):',
			'',
			'  gh auth login              paste the token when asked',
			'  gh auth setup-git          so git pushes with it',
			'  git config --global user.name "Your Name"',
			'  git config --global user.email you@example.com',
			'',
			"Type exit when you're done, and start the box again without --login.",
			'Anyone using it spends these logins, and pushes as that GitHub login.',
			'',
		].join('\n'),
	)
	return docker([...run(name, '-it', image), 'bash'], { stdio: 'inherit' }).status ?? 1
}

/**
 * Runs this runner in a Docker box instead: the folders mounted at their own paths, its own logins, and the house
 * reached over the network with this runner's key, never through this machine's localhost. Without a login it stops
 * and prints `loginLine`, which opens a shell to sign in. Answers its exit code.
 */
export async function box({ server, name, key, dirs, flags, loginLine }) {
	if (!ready(name)) return 1
	const logins = peek(
		name,
		"grep -q '\"' ~/.pi/agent/auth.json 2>/dev/null || test -s ~/.claude/.credentials.json || test -s ~/.codex/auth.json",
	)
	if (logins.status !== 0) {
		console.log(
			`\n${name}'s box needs a model login. Sign in to one in its shell, then start ${name} again:\n\n  ${loginLine}\n`,
		)
		return 1
	}

	console.log('Starting the box…')
	const container = `arbe-runner-${name}`
	const child = spawn(
		'docker',
		[
			...run(name, '--init', '--name', container, '--hostname', `${name}-box`),
			...dirs.flatMap((dir) => ['-v', `${dir}:${dir}`]),
			'-e',
			'ARBE_KEY',
			'-e',
			'ARBE_BOX=1',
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
	for (const signal of ['SIGINT', 'SIGTERM'])
		process.on(signal, () => docker(['stop', '-t', '5', container], { stdio: 'ignore' }))
	return new Promise((resolve) => child.on('exit', (code) => resolve(code ?? 0)))
}
