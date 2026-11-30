/**
 * What changed, and the sidebar foot's one item about it: "Update" when the owner's restart is waiting, otherwise
 * "What's new", with a dot until this browser has looked. Either opens What changed, which carries Restart while an
 * update waits. Settings keeps the same popover behind its own Version section.
 */
import html from '@solidjs/html'
import { createEffect, createSignal, For, onSettled, Show } from 'solid-js'
import { api, changes, me, restart, restarting, server } from './server.js'
import { Popover } from './popover.js'
import { Panes } from './panes.js'
import { report } from './notice.js'
import { busy, Busy } from './busy.js'
import { desktopVersion, installShellUpdate, shellUpdate } from './desktop.js'
import { Dot } from './dot.js'

const REPO = 'https://github.com/oskarrough/ade'
/** This browser's newest version seen: a device's state, like the sidebar width, not a person's */
const SEEN_VERSION = 'ade.seenVersion'
/** A commit that changes nothing a person would notice says so; those fold into one line per group */
const INTERNAL = /nothing changes for you/i

/** The checkout's commit or the installed release's tag; null for an install that names neither */
const version = () => server().release ?? server().commit
/** `version`, shortened to a commit's first seven characters; a release's tag is already short */
const shortVersion = () => server().release ?? server().commit?.slice(0, 7)
/** Where the running version lives in the source: a commit's page on a checkout, a release's on an install */
const sourceHref = () =>
	server().release
		? `${REPO}/releases/tag/${server().release}`
		: server().commit && `${REPO}/commit/${server().commit}`

/** Whether the owner's restart is waiting: a server whose code changed, or that has a newer release staged; in arbe
 * desktop, a newer app */
const restarts = () =>
	(server().stale || server().staged) &&
	server().settings?.restarts &&
	me() === server().settings.owner
const updateShown = () => restarts() || Boolean(shellUpdate())

/** Whether the foot is too narrow for its item, which then steps out and leaves its dot on the settings gear */
const [tucked, setTucked] = createSignal(false)

const [seen, setSeen] = createSignal(localStorage.getItem(SEEN_VERSION))
/** Whether a restart brought a version newer than the one this browser last looked at; a checkout pulled but not
 * yet restarted isn't running its news */
const hasNews = () => {
	const v = version()
	return Boolean(v) && !server().stale && seen() !== null && seen() !== v
}
const remember = (version) => {
	localStorage.setItem(SEEN_VERSION, version)
	setSeen(version)
}
const markSeen = () => {
	const v = version()
	if (v && seen() !== v) remember(v)
}
const changesPath = () => {
	const since = !server().release && hasNews() ? seen() : null
	return `/api/changes${since ? `?since=${since}` : ''}`
}

/** 24 Nov, with the year when it isn't this one */
const dayOfCommit = (at) => {
	const date = new Date(at)
	return date.toLocaleDateString('en-GB', {
		day: 'numeric',
		month: 'short',
		...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
	})
}

/** Commits grouped by day, or as one group under the release's tag on an installed copy; each group's commits that
 * say nothing changes for the person fold into one count, the rest kept in order */
const groupChanges = (commits, release) => {
	const groups = []
	let open
	for (const commit of commits) {
		const label = release ?? dayOfCommit(commit.at)
		if (!open || open.label !== label) {
			open = { label, items: [], folded: 0 }
			groups.push(open)
		}
		if (INTERNAL.test(commit.subject)) open.folded++
		else open.items.push(commit)
	}
	return groups
}

/** The settings gear's dot: news or an update the foot has no room to show, one click away in Settings' Version */
export const tuckedNews = () => tucked() && (updateShown() || hasNews())

let panel
/** Opens What changed from anywhere: Jump, Settings, or the foot's own line */
export const openVersion = () => panel?.showPopover()

/** Restart into the waiting update: the server's own restart, or arbe desktop's install */
function restartUpdate() {
	return busy(async () => (restarts() ? restart() : installShellUpdate()))
}
/** What a waiting update brings, in the head beside Restart: how many commits since the server started, the staged
 * release, or arbe desktop's newer app */
const updateHead = () => {
	if (!restarts()) return `arbe desktop ${shellUpdate()} is out`
	if (server().staged) return `ade ${server().staged} is ready`
	const count = changes().length
	if (!count) return 'ade changed since it started'
	return `${count} change${count === 1 ? '' : 's'} since you restarted`
}

/** Where a subject's headline ends and the quieter line under it starts: a colon or semicolon, or a comma before "and"
 * or "but" opening a clause of its own ("…, and Restart sits in What changed"), the joining word dropped */
const SPLIT = /[:;] |, (?:and|but) (?=[A-Z]|(?:a|an|the|its|each|every|your|any|one|so) )/

/** A subject as a headline and the quieter line under it, or all headline when it reads as one thought */
const splitSubject = (subject) => {
	const at = SPLIT.exec(subject)
	if (!at) return { headline: subject, detail: '' }
	const detail = subject.slice(at.index + at[0].length)
	return {
		headline: subject.slice(0, at.index),
		detail: detail[0].toUpperCase() + detail.slice(1),
	}
}

/**
 * The sidebar foot's one item and the What changed popover behind it: "Update" while the owner's restart is waiting,
 * with Restart in the popover's head; "What's new" otherwise, with an unread dot until this browser has looked at
 * the newest restart. Where the foot has no room for it, it steps out and its dot moves onto the settings gear.
 * Jump and Settings open the same panel through `openVersion`.
 */
export function FootNews() {
	const [commits, setCommits] = createSignal([])
	const [isNews, setIsNews] = createSignal(false)
	const update = restartUpdate()
	const groups = () => groupChanges(commits(), server().release)
	let toggle
	/** Whether the foot, at its buttons' own widths, has room for this one too; Runners would shrink to make room */
	const measure = () => {
		const foot = toggle.parentElement
		const room = foot.clientWidth
		toggle.style.position = 'absolute'
		foot.style.width = 'max-content'
		const gap = Number.parseFloat(getComputedStyle(foot).columnGap) || 0
		const needs = foot.getBoundingClientRect().width + gap + toggle.offsetWidth
		foot.style.width = ''
		toggle.style.position = ''
		setTucked(needs > room)
	}
	onSettled(() => {
		const watcher = new ResizeObserver(measure)
		watcher.observe(toggle.parentElement)
		for (const el of toggle.parentElement.children) if (el.tagName === 'BUTTON') watcher.observe(el)
		return () => watcher.disconnect()
	})
	/** A commit the waiting restart brings: in the server's checkout, not yet running */
	const waiting = (commit) =>
		Boolean(restarts()) &&
		changes().some((change) => change.at === commit.at && change.subject === commit.subject)
	// The first version this browser ever sees is read as caught up, not as news
	createEffect(
		() => seen() === null && version(),
		(v) => {
			if (v) remember(v)
		},
	)
	// Nor is a restart that brought only internal changes
	createEffect(
		() => hasNews() && changesPath(),
		(path) => {
			if (!path) return
			api(path).then(
				({ commits }) => commits.every((commit) => INTERNAL.test(commit.subject)) && markSeen(),
				() => {},
			)
		},
	)
	return html`<${Popover}
		class="version-list"
		button=${() =>
			html`<button
				type="button"
				ref=${(el) => (toggle = el)}
				class=${() => ['ghost small foot-toggle version-toggle', { tucked: tucked() }]}
				data-fuzz-skip
				title=${() =>
					updateShown()
						? 'An update is waiting'
						: hasNews()
							? 'New since you last looked'
							: 'What changed'}
			>
				<span>${() => (updateShown() ? 'Update' : "What's new")}</span>
				<${Show} when=${() => !updateShown() && hasNews()}><${Dot} state="done" /><//>
			</button>`}
		ref=${(el) => (panel = el)}
		onToggle=${(event) => {
			if (event.newState !== 'open') return
			setIsNews(hasNews())
			api(changesPath()).then(({ commits }) => setCommits(commits), report)
			markSeen()
		}}
	>
		<${Panes}
			title=${() => (updateShown() ? updateHead() : 'What changed')}
			actions=${html`<${Show} when=${updateShown}>
				<button
					type="button"
					class="small"
					data-fuzz-skip
					disabled=${() => update.state() === 'busy' || Boolean(restarting())}
					onClick=${(_e) => update()}
				>
					<${Busy} state=${() => (restarting() ? 'busy' : update.state())}>Restart<//>
				</button>
			<//>`}
			open=${() => false}
			onClose=${(_event) => panel.hidePopover()}
		>
			<ol class="change-groups">
				<${For} each=${groups}>
					${(group) =>
						html`<li>
							<h3>${() => group.label}</h3>
							<ul>
								<${For} each=${() => group.items}>
									${(commit) =>
										html`<li class=${() => ({ new: isNews() || waiting(commit) })}>
											<span>${() => splitSubject(commit.subject).headline}</span>
											<${Show} when=${() => splitSubject(commit.subject).detail}>
												<small>${() => splitSubject(commit.subject).detail}</small>
											<//>
										</li>`}
								<//>
								<${Show} when=${() => group.folded > 0}>
									<li class="folded">
										<small
											>Plus ${() => group.folded} internal
											change${() => (group.folded === 1 ? '' : 's')}</small
										>
									</li>
								<//>
							</ul>
						</li>`}
				<//>
			</ol>
		<//>
	<//>`
}

/** Version, Settings' own small section: ade's version, the desktop's if there is one, What's new, and Restart
 * when an update is waiting */
export function VersionSection() {
	const update = restartUpdate()
	return html`<${Show} when=${() => version() || desktopVersion()}>
		<h3>Version</h3>
		<ul class="rows version-section">
			<li>
				<div>
					<${Show} when=${version}
						><span
							>ade
							<a href=${sourceHref} target="_blank" rel="noopener noreferrer"
								>${shortVersion}</a
							></span
						><//
					>
					<${Show} when=${desktopVersion}><span>arbe desktop ${desktopVersion}</span><//>
				</div>
				<div class="actions">
					<${Show} when=${updateShown}>
						<button
							type="button"
							class="ghost small"
							data-fuzz-skip
							disabled=${() => update.state() === 'busy' || Boolean(restarting())}
							onClick=${(_e) => update()}
						>
							<${Busy} state=${() => (restarting() ? 'busy' : update.state())}>Restart<//>
						</button>
					<//>
					<button type="button" class="ghost small" onClick=${(_e) => openVersion()}>
						${() => (hasNews() ? 'What’s new' : 'What changed')}
					</button>
				</div>
			</li>
		</ul>
	<//>`
}
