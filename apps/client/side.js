/**
 * The side column beside a thread: one page at a time, its siblings as tabs (the thread's details, and Recap, Canvas
 * when their modules are on, and Trail). The thread's name opens it on Details; its tabs do the rest.
 */
import html from '@solidjs/html'
import { createSignal, For, Show } from 'solid-js'
import { Icon } from './icons.js'
import { server } from './server.js'

const PAGES = [
	{ key: 'details', label: 'Details' },
	{ key: 'recap', label: 'Recap', title: 'Where this thread stands' },
	{ key: 'canvas', label: 'Canvas', title: "This thread's canvas" },
	{ key: 'trail', label: 'Trail', title: 'What happened, step by step' },
]
/** A thread's pages: its details always, the rest once it exists and their modules are on */
const pagesOf = (id) =>
	PAGES.filter(
		(page) =>
			['details', 'trail'].includes(page.key) || (id && server().modules.includes(page.key)),
	)

/** The page each thread's column shows; a thread with none has it closed */
const [shown, setShown] = createSignal(new Map())
export const sideOf = (id) => {
	const key = shown().get(id)
	if (!key) return undefined
	const pages = pagesOf(id)
	return pages.find((page) => page.key === key) ?? pages[0]
}
/** The page each thread's column showed last, for the toggle to open it on again */
const last = new Map()
/** Shows a page in the thread's column, or closes it with none */
export const openSide = (id, key) =>
	setShown((pages) => {
		if (pages.has(id)) last.set(id, pages.get(id))
		const next = new Map(pages)
		if (key) next.set(id, key)
		else next.delete(id)
		return next
	})
export const toggleSide = (id, key) => openSide(id, sideOf(id)?.key === key ? null : key)

/** The column's head: a page's name, or the tabs between its pages; the active one closes the column */
export const PageTabs = (props) => html`
	<${Show}
		when=${() => pagesOf(props.id).length > 1}
		fallback=${html`<h2>${() => sideOf(props.id)?.label}</h2>`}
	>
		<nav class="tabs">
			<${For} each=${() => pagesOf(props.id)}>
				${(page) => html`
					<button
						type="button"
						class="ghost small"
						aria-pressed=${() => String(sideOf(props.id)?.key === page.key)}
						onClick=${(_event) => toggleSide(props.id, page.key)}
					>
						${page.label}
					</button>
				`}
			<//>
		</nav>
	<//>
`

/** Opens and shuts the column from one spot: the thread's header while it's shut, the column's own once it's open, which line up at the window's edge */
export const SideToggle = (props) => html`
	<button
		type="button"
		class="ghost small side-toggle"
		aria-label=${() => (sideOf(props.id) ? 'Hide the side panel' : 'Show the side panel')}
		title=${() => (sideOf(props.id) ? 'Hide the side panel' : 'Show the side panel')}
		aria-pressed=${() => String(Boolean(sideOf(props.id)))}
		onClick=${(_event) =>
			openSide(props.id, sideOf(props.id) ? null : (last.get(props.id) ?? 'details'))}
	>
		<${Icon} name=${() => (sideOf(props.id) ? 'panel-open' : 'panel')} />
	</button>
`
