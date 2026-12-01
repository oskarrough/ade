// Runs in the arbe page before its own scripts. arbe has no notifications of its
// own, so this watches the thread list the page fetches anyway and tells the
// app when a thread finishes or starts waiting for you.
;(() => {
	/** The app's runtime, which MyGo puts on every page before this runs */
	const { mygo } = /** @type {any} */ (window)
	if (!mygo) return
	// The app's own starting page has nothing of this
	if (location.protocol === 'mygo:' || location.hostname === 'mygo.localhost') return
	const mark = () => {
		const root = document.documentElement
		root.dataset.desktop = ''
		rememberTheme(root)
	}
	if (document.documentElement) mark()
	else document.addEventListener('DOMContentLoaded', mark, { once: true })
	// Plain http to a tailnet address isn't a secure context, so the page has no
	// navigator.clipboard; the app's clipboard stands in.
	if (!navigator.clipboard)
		Object.defineProperty(navigator, 'clipboard', {
			value: {
				writeText: (text) => mygo.call('Desktop.WriteText', String(text)),
				readText: () => mygo.call('Desktop.ReadText'),
			},
		})
	/**
	 * The theme you pinned in arbe, applied before the page paints, and kept by the app for its starting page, which arbe
	 * can't reach while it's down
	 */
	function rememberTheme(root) {
		let pinned = null
		try {
			pinned = localStorage.getItem('arbe.theme')
		} catch {}
		if (pinned === 'light' || pinned === 'dark') root.dataset.theme = pinned
		const tell = () => mygo.call('Desktop.Theme', root.dataset.theme || '').catch(() => {})
		tell()
		new MutationObserver(tell).observe(root, { attributes: true, attributeFilter: ['data-theme'] })
	}
	const seen = new Map()
	let primed = false
	const watch = (rows) => {
		for (const row of rows) {
			const before = seen.get(row.id)
			seen.set(row.id, row.status)
			if (!primed || before === row.status) continue
			if (row.status === 'blocked')
				mygo.call('Desktop.Notify', row.id, row.title, 'Waiting for you')
			else if (before === 'working' && row.status !== 'working')
				mygo.call('Desktop.Notify', row.id, row.title, 'Done')
		}
		primed = true
	}
	const fetch = window.fetch
	window.fetch = function (input, init) {
		const answer = fetch.call(this, input, init)
		const path = new URL(input instanceof Request ? input.url : String(input), location.href)
			.pathname
		if (path === '/api/threads')
			answer
				.then((response) => response.clone().json())
				.then((rows) => Array.isArray(rows) && watch(rows))
				.catch(() => {})
		return answer
	}
})()
