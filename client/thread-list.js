/** The same thread row in the list, its family, and a bot's other threads; with search on, its field above them; its foot opens the inbox, and offers a reload once arbe has changed since the page loaded. */
import html from '@solidjs/html'
import { Icon } from './icons.js'
import { createEffect, createSignal, For, Show } from 'solid-js'
import {
	archivedThreads,
	archiveThread,
	pauseThread,
	bots,
	current,
	feedView,
	followThread,
	fork,
	homeBot,
	hrefOf,
	waiting,
	api,
	openInbox,
	openUsage,
	openThread,
	page,
	renameThread,
	runners,
	server,
	sidebarReady,
	threadOf,
	threadRows,
} from './server.js'
import { Dot } from './dot.js'
import { doing, shortLabel, formatAgent, writtenTo } from './agent.js'
import { agoNow, lasted } from './time.js'
import { report } from './notice.js'
import { EditInPlace } from './edit-in-place.js'
import { copyText, nativeMenu } from './desktop.js'
import { openSide } from './side.js'
import { RunnerList } from './runner.js'
import { openTaskForm, ScheduledTaskList } from './schedule.js'
import { Settings } from './settings.js'
import { BotItem, NewBot } from './bot.js'
import { SearchField } from '../modules/search/client.js'
import { cards, HoverCard, HoverFrame } from './hover-card.js'
import { FootUpdate } from './version.js'

/** Whether New bot's name field shows at the top of the bots; jump.js opens it too */
export const [creatingBot, setCreatingBot] = createSignal(false)

/** Whether the Archived page has the list's place; New bot from Jump leaves it */
const [archivedPage, setArchivedPage] = createSignal(false)
export { setArchivedPage }

export function ThreadList() {
	/** Most recently answered first, anywhere, not only at home; a bot that's never answered sits last, oldest-made first */
	const sortedBots = () =>
		bots.toSorted((a, b) =>
			a.answeredAt && b.answeredAt
				? a.answeredAt < b.answeredAt
					? 1
					: -1
				: a.answeredAt
					? -1
					: b.answeredAt
						? 1
						: a.home - b.home,
		)
	return html`
		<nav class="thread-list" aria-label="Threads">
			<${HoverFrame} />
			<${Show}
				when=${() => !archivedPage()}
				fallback=${html`<${ArchivedPage} onBack=${(_e) => setArchivedPage(false)} />`}
			>
				<ul class="top-row">
					<${Show} when=${() => server().modules.includes('search')}>
						<${SearchField} />
					<//>
					<${NewRow}
						label="Thread"
						title="New thread"
						current=${() => page().kind === 'threads' && !current()}
						onPick=${(_e) => openThread(null)}
					/>
					<${Show} when=${() => server().modules.includes('bots')}>
						<${NewRow} label="Bot" title="New bot" onPick=${(_e) => setCreatingBot(true)} />
					<//>
				</ul>
				<${Show} when=${() => sidebarReady()}>
					<${Show} when=${() => server().modules.includes('inbox')}>
						<ul class="inbox-row">
							<li
								class=${() => ['new', { current: page().kind === 'inbox', waiting: waiting().length > 0 }]}
							>
								<button
									type="button"
									class="row"
									title="Show what needs your attention"
									aria-pressed=${() => String(page().kind === 'inbox')}
									aria-label=${() => (waiting().length ? `Inbox, ${waiting().length}` : 'Inbox')}
									onClick=${(_e) => {
										setArchivedPage(false)
										if (page().kind === 'inbox') openThread(current())
										else openInbox()
									}}
								>
									<span class="plus" aria-hidden="true"></span>
									Inbox
									<small aria-hidden="true">${() => waiting().length || ''}</small>
								</button>
							</li>
						</ul>
					<//>
					<${Show} when=${() => server().modules.includes('bots')}>
						<h2>Bots</h2>
						<ul class="bots">
							<${Show} when=${() => creatingBot()}
								><${NewBot} onDone=${(_e) => setCreatingBot(false)}
							/><//>
							<${For} each=${sortedBots}>${(bot) => html`<${BotItem} bot=${() => bot} />`}<//>
						</ul>
						<h2>Threads</h2>
					<//>
					<ul>
						<${For}
							each=${() =>
								threadRows()
									.open.filter((row) => !homeBot(row.id) && !threadOf(row.parent))
									.map((row) => threadOf(row.id))
									.filter(Boolean)}
						>
							${(thread) => html`<${ThreadItem} thread=${() => thread} />`}
						<//>
						<${Show} when=${() => archivedThreads.length}>
							<li class="new archived-row">
								<button type="button" class="row" onClick=${() => setArchivedPage(true)}>
									<span class="plus" aria-hidden="true"></span>
									Archived
									<small aria-hidden="true">${() => archivedThreads.length}</small>
								</button>
							</li>
						<//>
					</ul>
				<//>
			<//>
			<${GetApp} />
			<footer class="list-foot">
				<${Settings} />
				<${RunnerList} />
				<${Show} when=${() => server().modules.includes('schedule')}><${ScheduledTaskList} /><//>
				<${Show} when=${() => server().modules.includes('usage')}>
					<button
						class="ghost small foot-toggle usage-toggle"
						type="button"
						title="Tokens and cost"
						aria-pressed=${() => String(page().kind === 'usage')}
						onClick=${(_event) => {
							if (page().kind === 'usage') openThread(current())
							else openUsage()
						}}
					>
						<span>Usage</span>
					</button>
				<//>
				<${FootUpdate} />
			</footer>
		</nav>
	`
}

const LATEST = 'https://github.com/oskarrough/arbe2/releases/latest/download/'
const HIDE_APP = 'arbe.hideGetApp'
/** The app for this computer: an installer, a disk image, or on Linux the line that installs it where it updates itself */
const app = (() => {
	const platform = /** @type {any} */ (navigator).userAgentData?.platform ?? navigator.platform
	if (/^Win/i.test(platform)) return { os: 'Windows', href: `${LATEST}arbe-desktop-windows.exe` }
	if (/^Mac/i.test(platform) && navigator.maxTouchPoints < 2)
		return { os: 'macOS', href: `${LATEST}arbe-desktop-mac.dmg` }
	if (/Linux/i.test(platform) && !/Android/i.test(navigator.userAgent))
		return { os: 'Linux', command: `curl -fsSL ${LATEST}install.sh | sh` }
})()

/** A quiet line above a browser's sidebar foot, never in arbe desktop: its card shows the app and one download */
function GetApp() {
	const [hidden, setHidden] = createSignal(localStorage.getItem(HIDE_APP) === '1')
	const [copied, setCopied] = createSignal(false)
	const shown = () => app && cards && !(/** @type {any} */ (window).mygo) && !hidden()
	return html`<${Show} when=${shown}>
		<div class="get-app">
			<button type="button" class="ghost small">
				<${Icon} name="download" />
				<span>Get the app</span>
			</button>
			<${HoverCard}
				class="app-card"
				content=${() => html`
					<img
						src="/icons/app.png"
						alt="arbe desktop, a thread and its sidebar"
						width="640"
						height="400"
					/>
					<${Show}
						when=${() => app.href}
						fallback=${html`<button
							type="button"
							class="primary"
							title=${app.command}
							onClick=${() => copyText(app.command).then(() => setCopied(true), report)}
						>
							${() => (copied() ? 'Copied; paste it in a terminal' : 'Copy the install line for Linux')}
						</button>`}
					>
						<button type="button" class="primary" onClick=${() => location.assign(app.href)}>
							Download for ${app.os}
						</button>
					<//>
					<button
						type="button"
						class="ghost small"
						onClick=${() => {
							localStorage.setItem(HIDE_APP, '1')
							setHidden(true)
						}}
					>
						Don’t show again
					</button>
				`}
			/>
		</div>
	<//>`
}

function ArchivedPage(props) {
	return html`
		<header class="page-head">
			<button
				type="button"
				class="ghost small"
				aria-label="Back to threads"
				onClick=${() => props.onBack()}
			>
				<${Icon} name="back" />
			</button>
			<h2>Archived</h2>
		</header>
		<ul class="thread-family">
			<${For} each=${() => archivedThreads}>
				${(thread) => html`<${ThreadItem} thread=${() => thread} archived />`}
			<//>
		</ul>
	`
}

function NewRow(props) {
	return html`
		<li class=${() => ['new', { current: props.current }]}>
			<button
				type="button"
				class="row"
				title=${() => props.title}
				aria-label=${() => props.title}
				onClick=${() => props.onPick()}
			>
				<span class="plus" aria-hidden="true"><${Icon} name="plus" /></span>
				<span>${() => props.label}</span>
			</button>
		</li>
	`
}

/** A thread's right-click menu in arbe desktop: used by thread rows and the thread header pill. A row passes its own onRename to edit itself in place; without one, Rename opens the thread details and focuses its title field there. */
export const threadMenu = (id, { archived = false, open = true, onRename } = {}) => {
	const paused = !!threadOf(id)?.paused
	return [
		open && { label: 'Open', run: () => openThread(id) },
		{ label: 'Rename…', run: onRename ?? (() => rename(id)) },
		// The details' Regenerate: the model writes a new title, over one set by hand too
		server().modules.includes('auto-title') &&
			!homeBot(id) && {
				label: 'Regenerate title',
				run: () => api(`/api/threads/${id}/auto-title`, {}),
			},
		{
			label: 'Fork',
			run: async () => {
				const { entries } = await api(`/api/threads/${id}?last=1`)
				const last = entries.at(-1)
				if (last) await fork(id, last.id)
			},
		},
		{
			label: 'Copy link',
			run: () => copyText(new URL(hrefOf(id), location.href).href),
		},
		server().modules.includes('schedule') && {
			label: 'Schedule a task…',
			run: () => openTaskForm(id),
		},
		!archived && {
			label: paused ? 'Resume' : 'Pause',
			run: () => pauseThread(id, !paused),
		},
		...(homeBot(id)
			? []
			: [
					null,
					{
						label: archived ? 'Unarchive' : 'Archive',
						run: () => archiveThread(id, !archived),
					},
				]),
	]
}
/** Opens the thread with its details, its title or bot name field ready to type in */
export const rename = (id) => {
	openThread(id)
	openSide(id, 'details')
	const label = homeBot(id) ? 'Bot name' : 'Thread title'
	requestAnimationFrame(() => {
		const field = document.querySelector(`input[aria-label="${label}"]`)
		if (!(field instanceof HTMLInputElement)) return
		field.focus()
		field.select()
	})
}

export function ThreadItem(props) {
	/** Whether this row's own title is open for editing, right where it sits; the row keeps its size either way */
	const [editing, setEditing] = createSignal(false)
	return html`
		<li
			title=${() => (cards ? undefined : props.thread.title)}
			style=${() => `--depth: ${props.depth ?? 0}`}
			class=${() => ({
				current: page().kind === 'threads' && props.thread.id === current(),
				archived: props.archived,
			})}
		>
			<a
				class="row"
				href=${() => hrefOf(props.thread.id)}
				onClick=${(event) => (editing() ? event.preventDefault() : followThread(event, props.thread.id))}
				onContextMenu=${(event) =>
					nativeMenu(
						event,
						threadMenu(props.thread.id, {
							archived: props.archived,
							onRename: () => setEditing(true),
						}),
					)}
			>
				<${Dot} state=${() => props.thread.status} />
				<${Show} when=${editing} fallback=${html`<span>${() => props.thread.title}</span>`}>
					<${EditInPlace}
						class="bare"
						aria-label="Thread title"
						title="Rename this thread"
						focused
						value=${() => props.thread.title}
						onSave=${(next) => renameThread(props.thread.id, next)}
						onDone=${(_e) => setEditing(false)}
					/>
				<//>
			</a>
			<${Show} when=${() => !editing()}>
				<${HoverCard} content=${() => html`<${ThreadCard} thread=${() => props.thread} />`} />
			<//>
			<${Show} when=${() => !homeBot(props.thread.id) && !editing()}>
				<button
					type="button"
					class="small archive"
					title=${() => (props.archived ? 'Bring this thread back' : 'Archive this thread')}
					onClick=${() => archiveThread(props.thread.id, !props.archived).catch(report)}
				>
					${() => (props.archived ? 'Unarchive' : 'Archive')}
				</button>
			<//>
		</li>
	`
}

const homeShort = (dir) => dir.replace(/^\/(home|Users)\/[^/]+/, '~')

/** Where an agent works: its folder, under its runner's own when relative */
const workingIn = (to) => {
	const root = runners.find((runner) => runner.name === to.runner)?.dir
	const dir = to.dir ?? root
	if (!dir) return
	return homeShort(/^([/\\]|[A-Za-z]:)/.test(dir) || !root ? dir : `${root}/${dir}`)
}

/** A message's opening words as plain text: up to its first code block, without markdown's marks */
const excerpt = (body = '') =>
	(body.split(/^\s*(?:```|~~~)/m)[0].trim() || body)
		.replace(/`|\*\*|^\s*(?:#+|>|[-*]|\d+\.)\s/gm, '')
		.replace(/\s+/g, ' ')
		.trim()

/** What a thread's row can't say: its whole title, the last thing said in it, what a working one is doing or why a failed one stopped, and where its agents run */
function ThreadCard(props) {
	const agents = () => props.thread.agents.filter((agent) => agent.to)
	/** The thread's last two messages, read again as new ones land */
	const [said, setSaid] = createSignal(/** @type {any[]} */ ([]))
	createEffect(
		() => [props.thread.id, props.thread.latest],
		([id]) => {
			let gone = false
			api(`/api/threads/${id}?last=2`).then(
				({ entries }) =>
					gone ||
					setSaid(
						entries.filter((entry) => entry.kind === 'arbe.message').map((entry) => entry.data),
					),
				() => {},
			)
			return () => {
				gone = true
			}
		},
	)
	const last = () => said().findLast((message) => !message.error)
	// A thread this page has open is already followed; any other is followed while its card shows, from its last message on
	const followed = feedView(
		() =>
			props.thread.status === 'working' &&
			!doing[props.thread.id] &&
			`agents/${props.thread.id}?from=${props.thread.latest}`,
	)
	const tool = () =>
		(doing[props.thread.id]
			? Object.values(doing[props.thread.id])
			: followed().flatMap((row) => (row.live ? [row.live] : []))
		)
			.map((live) => live.run && live.tools?.at(-1)?.name)
			.find(Boolean)
	const status = () => {
		if (props.thread.status === 'working') {
			const since = said().at(-1)?.createdAt
			return [tool() ? `running ${tool()}` : 'working', since && lasted(Date.parse(since))]
				.filter(Boolean)
				.join(', ')
		}
		if (props.thread.status !== 'error') return ''
		const error = said()
			.findLast((message) => message.error)
			?.body?.trim()
		return error?.split(/\n/)[0] || 'failed'
	}
	return html`
		<p class="title">${() => props.thread.title}</p>
		<${Show} when=${last}>
			<div class="said">
				<p>
					<span class="who">${() => shortLabel(last().author)}</span>
					<${Show} when=${() => props.thread.status !== 'working'}>
						<time>${() => agoNow(Date.parse(last().createdAt))}</time>
					<//>
				</p>
				<p class="excerpt">${() => excerpt(last().body)}</p>
			</div>
		<//>
		<${Show} when=${status}>
			<p class=${() => ['status', props.thread.status]}>${status}</p>
		<//>
		<${For}
			each=${() => [
				...new Set(
					agents().map((agent) =>
						agent.to.model
							? formatAgent({
									...agent.to,
									thinkingLevel:
										agent.to.thinkingLevel === 'off' ? undefined : agent.to.thinkingLevel,
								})
							: writtenTo(agent.to),
					),
				),
			]}
		>
			${(to) => html`<small>${to}</small>`}
		<//>
		<${For}
			each=${() => [
				...new Set(
					agents()
						.map((agent) => workingIn(agent.to))
						.filter(Boolean),
				),
			]}
		>
			${(folder) => html`<small>${folder}</small>`}
		<//>
	`
}
