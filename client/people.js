/** Settings' People and Devices, the owner's alone: an invite's link, who's in and the runners they added; and the
 * owner's link that brings their own other device in */
import html from '@solidjs/html'
import { createSignal, For, Show } from 'solid-js'
import { api, runners, write } from './server.js'
import { Sure } from './sure.js'
import { busy, Busy } from './busy.js'
import { report } from './notice.js'
import { tidyName } from './runner.js'
import { joinHouse } from './desktop.js'

export const [invited, setInvited] = createSignal(/** @type {{name: string, at: string}[]} */ ([]))
/** Where someone on another machine reaches the house, null when nobody can, and the port Serve should point at */
const [reach, setReach] = createSignal({ address: '', servePort: 0 })
/** Who holds an invite and where the house is reached, asked again each time Settings opens */
export const loadInvites = () =>
	api('/api/invites')
		.then(({ invites, address, servePort }) => {
			setInvited(invites)
			setReach({ address, servePort })
		})
		.catch(report)
/** Said instead of a link only this machine opens */
function Unreachable() {
	return html`<p class="mute">
		Nobody else can reach this house: it’s open only on this machine. Run
		<code>tailscale serve --bg ${() => reach().servePort}</code> here, then come back for the link.
	</p>`
}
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

/** People's rows: the invite form, and who's in */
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
		<div>
			<ul class="rows">
				<li class="wide connect-runner" data-find="invite">
					<div>
						<span>Invite someone</span>
						<small
							>Only people with an invite get in. Share this machine with them in
							<a href="https://tailscale.com/kb/1084/sharing" target="_blank" rel="noopener"
								>Tailscale</a
							>
							so they can reach it, then send the invite link so they can enter, under the name you
							give. Each can use every runner in the house, yours included.</small
						>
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
							disabled=${() => add.state() === 'busy' || reach().address === null}
							aria-busy=${() => add.state() === 'busy'}
						>
							<${Busy} state=${add.state}>Copy invite link<//>
						</button>
					</form>
					<${Show} when=${() => reach().address === null}><${Unreachable} /><//>
					<${Show} when=${() => error()}><p class="bad">${() => error()}</p><//>
					<${Show} when=${shown}>
						<p class="mute">
							${() =>
								shown().copied
									? `Copied ${shown().name}’s invite link; it brings them in as ${shown().name}. It’s shown once.`
									: `Send ${shown().name} this invite link; it brings them in as ${shown().name}. It’s shown once.`}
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

/** Devices: the owner's own link, which signs a device in as them, nothing like an invite; and in arbe desktop, joining
 * another house with an invite link */
export function Devices(props) {
	const ownerLink = busy(async () => setDeviceLink((await api('/api/link', {})).link))
	return html`
		<ul class="rows">
			<${Show} when=${() => joinHouse}>
				<li data-find="join">
					<div>
						<span>Join another house</span>
						<small>Paste the invite link a friend sent you, or a house’s address.</small>
					</div>
					<button type="button" class="small" onClick=${(_event) => joinHouse()}>Join…</button>
				</li>
			<//>
			<${Show} when=${() => props.owns}>
				<li class="wide connect-runner" data-find="devices">
					<div>
						<span>Your other devices</span>
						<small>This link brings a device in as you.</small>
					</div>
					<button
						type="button"
						class="small"
						disabled=${() => ownerLink.state() === 'busy' || reach().address === null}
						onClick=${(_event) => ownerLink()}
					>
						<${Busy} state=${ownerLink.state}>Get my device link<//>
					</button>
					<${Show} when=${() => reach().address === null}><${Unreachable} /><//>
					<${Show} when=${deviceLink}>
						<p class="mute">
							Open this on your own phone or laptop. It signs in as you, so never send it to anyone.
						</p>
						<${Link} link=${deviceLink} />
					<//>
				</li>
			<//>
		</ul>
	`
}

function Person(props) {
	const theirs = () =>
		runners.filter((runner) => runner.by === `~${props.person.name}`).map((runner) => runner.name)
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
