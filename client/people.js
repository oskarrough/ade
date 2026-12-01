/** Settings' Sharing: the house as others reach it, then everyone in it, each with the link that brings a device in as
 * them. The owner invites, copies anyone's link and removes people; a guest sees the house and their own link. */
import html from '@solidjs/html'
import { createSignal, For, Show } from 'solid-js'
import { api, me, runners, server, write } from './server.js'
import { Sure } from './sure.js'
import { busy, Busy } from './busy.js'
import { report } from './notice.js'
import { tidyName } from './runner.js'
import { unmarked } from './agent.js'
import { shortVersion } from './version.js'
import { Popover } from './popover.js'
import { renderSVG } from 'uqr'

export const [invited, setInvited] = createSignal(
	/** @type {{name: string, at: string, link: string | null, message: string | null}[]} */ ([]),
)
/** Where someone on another machine reaches the house, null when nobody can, the port Serve should point at, and what
 * keeps Serve from giving an address: 'tailscale', 'magicdns', 'https', 'operator', 'serve', or 'service' when only a
 * Tailscale Service, which other tailnets can't reach, serves the house */
const [reach, setReach] = createSignal({ address: '', servePort: 0, fix: null })
/** The Tailscale share link the house keeps for every invite's message, and this machine's page in Tailscale's admin */
const [share, setShare] = createSignal('')
const [machine, setMachine] = createSignal('https://login.tailscale.com/admin/machines')
/** Who holds an invite and where the house is reached, asked again each time Settings opens; the owner's to ask */
export const loadInvites = () =>
	api('/api/invites')
		.then((got) => {
			setInvited(got.invites)
			setReach({ address: got.address, servePort: got.servePort, fix: got.fix })
			setShare(got.share)
			setMachine(got.machine)
		})
		.catch(report)
/** The last invite made here, {name, link}, whose message step 2 copies */
const [shown, setShown] = createSignal(null)
/** The asker's own link, shown until Settings closes */
const [deviceLink, setDeviceLink] = createSignal('')
export const forgetLink = () => {
	setShown(null)
	setDeviceLink('')
}

const owns = () => me() === server().settings?.owner
/** The address the house is shared at: Serve's for the owner, or the one a guest came by */
const address = () => (owns() ? reach().address : location.origin)
const serveCommand = () => `tailscale serve --bg ${reach().servePort}`

/** Why nobody else, or nobody on another tailnet, can reach the house, and the one step that fixes it */
function Unreachable() {
	const admin = html`<a href="https://login.tailscale.com/admin/dns" target="_blank" rel="noopener"
		>Tailscale’s DNS settings</a
	>`
	return html`<li data-find="reach">
		${() => (reach().fix === 'service' ? '' : 'Nobody else can reach this house yet.')}
		${() =>
			({
				service: html`Only a Tailscale Service serves this house, and friends on other tailnets
					can’t reach a Service. Run <code>${serveCommand}</code> here so they reach it through this
					machine.`,
				tailscale: html`Tailscale isn’t running here: run <code>tailscale up</code>, then
					<code>${serveCommand}</code>.`,
				magicdns: html`MagicDNS is off for your tailnet: turn it on, with HTTPS, in ${admin}, then
					run <code>${serveCommand}</code>.`,
				https: html`HTTPS is off for your tailnet: turn it on in ${admin}, then run
					<code>${serveCommand}</code>.`,
				operator: html`Tailscale lets only root and its operator change Serve: run
					<code>sudo tailscale set --operator=$USER</code> once, then
					<code>${serveCommand}</code>.`,
			})[reach().fix] ?? html`Run <code>${serveCommand}</code> here.`}
	</li>`
}

/** A link as a QR code to scan with a phone, drawn only once its button is pressed, since the link is a key */
function QR(props) {
	let code
	return html`<${Popover}
		class="qr"
		end=${true}
		button=${html`<button type="button" class="small" title="Show it as a QR code to scan">QR</button>`}
		onToggle=${(event) => {
			code.innerHTML =
				event.newState === 'open' ? renderSVG(props.link, { border: 2, pixelSize: 4 }) : ''
		}}
	>
		<div ref=${(el) => (code = el)} role="img" aria-label="QR code of the link"></div>
	<//>`
}

/** A link shown with its copy in the corner, and its QR code when `qr` is the link to draw */
function Link(props) {
	const [copied, setCopied] = createSignal(false)
	const copy = () =>
		navigator.clipboard
			.writeText(props.link)
			.then(() => setCopied(true))
			.catch(report)
	return html`<div class="command">
		<pre>${() => props.link}</pre>
		<span class="actions">
			<button type="button" class="small" onClick=${(_event) => copy()}>
				${() => (copied() ? 'Copied' : (props.label ?? 'Copy'))}
			</button>
			<${Show} when=${() => props.qr}><${QR} link=${() => props.qr} /><//>
		</span>
	</div>`
}

/** Copies a link, saying so on the button for a moment; `get` makes it when there's none to copy yet */
function CopyLink(props) {
	const [copied, setCopied] = createSignal(false)
	const copy = busy(async () => {
		await navigator.clipboard.writeText(await props.get())
		setCopied(true)
		setTimeout(() => setCopied(false), 2000)
	})
	return html`<button
		type="button"
		class="small"
		title=${() => props.title}
		disabled=${() => copy.state() === 'busy'}
		onClick=${(_event) => copy()}
	>
		<${Busy} state=${copy.state}>${() => (copied() ? 'Copied' : props.label)}<//>
	</button>`
}

/** The asker's own link, which brings another device of theirs in as them; once shown, it takes the button's place */
function OwnLink() {
	const ownLink = busy(async () => setDeviceLink((await api('/api/link', {})).link))
	return html`<${Show}
		when=${deviceLink}
		fallback=${html`<button
			type="button"
			class="small"
			disabled=${() =>
				ownLink.state() === 'busy' || (!address() && !(owns() && reach().fix === 'service'))}
			onClick=${(_event) => ownLink()}
		>
			<${Busy} state=${ownLink.state}>Open on another device<//>
		</button>`}
	>
		<p class="mute">
			Open this on your own phone or laptop. It brings it in as you, so never send it to anyone.
		</p>
		<${Link} link=${deviceLink} qr=${deviceLink} />
	<//>`
}

export function Sharing() {
	const [name, setName] = createSignal('')
	const [error, setError] = createSignal('')
	const add = busy(
		async () => {
			setError('')
			const { name: who, link } = await write('/api/invites', { name: name().trim() })
			setShown({ name: who, link })
			setName('')
			await loadInvites()
		},
		{ onError: (failure) => setError(failure.message) },
	)
	const keepShare = busy(
		async (given) => {
			setError('')
			if (given.trim() === share()) return
			setShare((await write('/api/share', { share: given })).share)
			await loadInvites()
		},
		{ onError: (failure) => setError(failure.message) },
	)
	const unreachable = () => reach().address === null
	/** The message for the last invite made here, as the house words it with the share link it keeps */
	const message = () => invited().find((person) => person.name === shown()?.name)?.message ?? ''
	const removeOthers = busy(async () => {
		for (const person of invited())
			await write(`/api/invites/${encodeURIComponent(person.name)}`, undefined, 'DELETE')
		setShown(null)
		await loadInvites()
	})
	return html`
		<header class="house" data-find="house">
			<span>${() => `${server().settings?.owner}’s house`}</span>
			<small>
				${() => (shortVersion() ? `arbe ${shortVersion()}` : 'arbe')}
				<${Show} when=${address}> · <span class="selectable">${address}</span><//>
			</small>
		</header>
		<ul class="rows">
			<li class="wide connect-runner" data-find="person-owner">
				<div>
					<span>${() => server().settings?.owner}</span>
					<small>${() => (owns() ? 'You, the owner' : 'The owner')}</small>
				</div>
				<${Show} when=${owns}><${OwnLink} /><//>
			</li>
			<${Show} when=${() => !owns()}>
				<li class="wide connect-runner" data-find="person-me">
					<div>
						<span>${() => unmarked(me())}</span>
						<small>You, invited by ${() => server().settings?.owner}</small>
					</div>
					<${OwnLink} />
				</li>
			<//>
			<${Show} when=${owns}>
				<${For} each=${invited}>${(person) => html`<${Person} person=${() => person} />`}<//>
			<//>
		</ul>
		<${Show} when=${owns}>
			<ul class="rows">
				<li class="wide connect-runner" data-find="invite">
					<div>
						<span>Invite someone</span>
						<small
							>Invite only people you’d hand your computer to. They use every runner here, and their
							agents run on yours as you.</small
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
							disabled=${() => add.state() === 'busy'}
							aria-busy=${() => add.state() === 'busy'}
						>
							<${Busy} state=${add.state}>Invite<//>
						</button>
					</form>
					<${Show} when=${() => error()}><p class="bad">${() => error()}</p><//>
					<ol class="invite-steps" start=${() => (unreachable() ? 0 : 1)}>
						<${Show} when=${unreachable}><${Unreachable} /><//>
						<li data-find="share" aria-disabled=${() => String(unreachable())}>
							Tailscale share link, so they can reach this machine
							<form
								onSubmit=${(event) => {
									event.preventDefault()
									keepShare(event.currentTarget.elements.share.value)
								}}
							>
								<input
									name="share"
									aria-label="Tailscale share link"
									placeholder="paste it here"
									spellcheck="false"
									autocomplete="off"
									disabled=${unreachable}
									value=${() => share()}
									onChange=${(event) => keepShare(event.currentTarget.value)}
								/>
								<button
									type="button"
									class="small"
									title="This machine in Tailscale: Share, then Copy share link, with Reusable on"
									disabled=${unreachable}
									onClick=${(_event) => window.open(machine(), '_blank', 'noopener')}
								>
									Open Tailscale
								</button>
							</form>
						</li>
						<li data-find="message" aria-disabled=${() => String(unreachable() || !message())}>
							${() =>
								message()
									? `Send ${shown().name} this message`
									: unreachable()
										? 'The message to send them'
										: 'Invite someone for the message to send them'}
							<${Show} when=${() => !unreachable() && message()}>
								<${Link} link=${message} label="Copy message" qr=${() => shown().link} />
							<//>
						</li>
					</ol>
					<p class="mute">Treat links like passwords: anyone holding one gets in as that person.</p>
				</li>
				<${Show} when=${() => invited().length}>
					<li data-find="remove-others">
						<div>
							<span>Remove others</span>
							<small>For a leaked link: everyone but you is out from their next request.</small>
						</div>
						<${Sure}
							class="small revoke"
							ask="remove all?"
							disabled=${() => removeOthers.state() === 'busy'}
							onConfirm=${(_event) => removeOthers()}
							><${Busy} state=${removeOthers.state}>Remove others<//><//
						>
					</li>
				<//>
			</ul>
		<//>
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
	/** An invite from before links could be shown again gets a new one, which closes the old */
	const link = async () => {
		if (props.person.link) return props.person.link
		const { link: made } = await write('/api/invites', { name: props.person.name })
		await loadInvites()
		return made
	}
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
			<span class="actions">
				<${CopyLink}
					label=${() => (props.person.link ? 'Copy link' : 'New link')}
					title=${() =>
						props.person.link
							? `The link that brings ${props.person.name} in`
							: `A new link for ${props.person.name}; their old one stops working`}
					get=${(_e) => link()}
				/>
				<${Sure}
					class="small revoke"
					title="Put them out: their link opens nothing from their next request, and their runners go offline"
					ask="remove?"
					disabled=${() => remove.state() === 'busy'}
					onConfirm=${(_event) => remove()}
					><${Busy} state=${remove.state}>Remove<//><//
				>
			</span>
		</li>
	`
}
