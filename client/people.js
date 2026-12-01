/** Settings' People and Devices, the owner's alone: whether only invited people get in, an invite's link, who's in and
 * the runners they added; and the owner's link that brings their own other device in */
import html from '@solidjs/html'
import { createSignal, For, Show } from 'solid-js'
import { api, runners, write } from './server.js'
import { Switch } from './dot.js'
import { Sure } from './sure.js'
import { busy, Busy } from './busy.js'
import { report } from './notice.js'
import { tidyName } from './runner.js'

export const [invited, setInvited] = createSignal(/** @type {{name: string, at: string}[]} */ ([]))
/** Who holds an invite, asked again each time Settings opens */
export const loadInvites = () =>
	api('/api/invites')
		.then(({ invites }) => setInvited(invites))
		.catch(report)
/** The last invite made here, {name, link}: an invite's key is shown once, so it's gone when Settings closes */
const [shown, setShown] = createSignal(null)
/** The owner's own link, also gone when Settings closes */
const [deviceLink, setDeviceLink] = createSignal('')
export const forgetLink = () => {
	setShown(null)
	setDeviceLink('')
}

/** A link shown once with its copy in the corner, under the note that says what it does */
function Link(props) {
	const [copied, setCopied] = createSignal(false)
	const copy = () =>
		navigator.clipboard
			.writeText(props.link)
			.then(() => setCopied(true))
			.catch(report)
	return html`<div class="command">
		<pre>${() => props.link}</pre>
		<button type="button" class="small" onClick=${(_event) => copy()}>
			${() => (copied() ? 'Copied' : 'Copy')}
		</button>
	</div>`
}

/** People's rows: who gets in, the invite form, and who's in. With invites off, the form and the list stay usable but
 * dimmed, since an invite opens nothing until they're on. */
export function People(props) {
	const [name, setName] = createSignal('')
	const [error, setError] = createSignal('')
	const add = busy(
		async () => {
			setError('')
			const { name: who, link } = await write('/api/invites', {
				name: name().trim(),
			})
			const copied = await navigator.clipboard.writeText(link).then(
				() => true,
				() => false,
			)
			setShown({ name: who, link, copied })
			setName('')
			await loadInvites()
		},
		{ onError: (failure) => setError(failure.message) },
	)
	return html`
		<ul class="rows">
			<li data-find="invites">
				<div>
					<span>Only invited people get in</span>
					<small
						>${() =>
							props.on
								? 'Only you and people with an invite get in, tailnet friends included. Each invited person can use every runner in the house, yours included.'
								: 'Anyone on your tailnet gets in under their Tailscale login and can use every runner in the house, yours included. Invites open nothing until this is on.'}</small
					>
				</div>
				<${Switch}
					on=${() => props.on}
					title=${() => `Only invited people get in: ${props.on ? 'on' : 'off'}`}
					disabled=${() => props.disabled}
					onToggle=${(_on) => props.onToggle()}
				/>
			</li>
		</ul>
		<div class=${() => ['invites', { off: !props.on }]}>
			<ul class="rows">
				<li class="wide connect-runner" data-find="invite">
					<div>
						<span>Invite someone</span>
						<small>A link that brings their browser in under the name you give.</small>
					</div>
					<form
						onSubmit=${(event) => {
							event.preventDefault()
							add()
						}}
					>
						<input
							aria-label="Who to invite"
							placeholder="a name, like sam"
							spellcheck="false"
							autocomplete="off"
							required
							value=${() => name()}
							onInput=${(event) => setName(tidyName(event.currentTarget))}
						/>
						<button
							type="submit"
							disabled=${() => add.state() === 'busy'}
							aria-busy=${() => add.state() === 'busy'}
						>
							<${Busy} state=${add.state}>Copy link<//>
						</button>
					</form>
					<${Show} when=${() => error()}><p class="bad">${() => error()}</p><//>
					<${Show} when=${shown}>
						<p class="mute">
							${() =>
								shown().copied
									? `Copied ${shown().name}’s link; it brings their browser in as ${shown().name}. It’s shown once.`
									: `Send ${shown().name} this link; it brings their browser in as ${shown().name}. It’s shown once.`}
						</p>
						<${Show} when=${() => !shown().copied}><${Link} link=${() => shown().link} /><//>
					<//>
				</li>
			</ul>
			<h3>Who’s in</h3>
			<ul class="rows">
				<li data-find="person-owner">
					<div>
						<span>${() => props.owner}</span>
						<small>You, the owner</small>
					</div>
				</li>
				<${For} each=${invited}>${(person) => html`<${Person} person=${() => person} />`}<//>
			</ul>
		</div>
	`
}

/** Devices: the owner's own link, which signs a device in as them; nothing like an invite */
export function Devices() {
	const ownerLink = busy(async () => setDeviceLink((await api('/api/link', {})).link))
	return html`
		<ul class="rows">
			<li class="wide connect-runner" data-find="devices">
				<div>
					<span>Your other devices</span>
					<small
						>Through Tailscale they read as you. To write, or while invites are required, a device
						needs your key: this link brings it in as you.</small
					>
				</div>
				<button
					type="button"
					class="small"
					disabled=${() => ownerLink.state() === 'busy'}
					onClick=${(_event) => ownerLink()}
				>
					<${Busy} state=${ownerLink.state}>Get my device link<//>
				</button>
				<${Show} when=${deviceLink}>
					<p class="mute">
						Open this on your own phone or laptop. It signs in as you, so never send it to anyone.
					</p>
					<${Link} link=${deviceLink} />
				<//>
			</li>
		</ul>
	`
}

function Person(props) {
	const theirs = () =>
		runners.filter((runner) => runner.by === props.person.name).map((runner) => runner.name)
	const remove = busy(async () => {
		await write(`/api/invites/${encodeURIComponent(props.person.name)}`, undefined, 'DELETE')
		if (shown()?.name === props.person.name) setShown(null)
		await loadInvites()
	})
	return html`
		<li data-find=${() => `person-${props.person.name}`}>
			<div>
				<span>${() => props.person.name}</span>
				<small
					>${() =>
						theirs().length
							? `Added ${theirs().join(', ')}`
							: `Invited ${new Date(props.person.at).toLocaleDateString()}`}</small
				>
			</div>
			<${Sure}
				class="small revoke"
				title="Put them out: their link opens nothing from their next request, and their runners go offline"
				ask="remove?"
				disabled=${() => remove.state() === 'busy'}
				onConfirm=${(_event) => remove()}
				><${Busy} state=${remove.state}>Remove<//><//
			>
		</li>
	`
}
