// Runs in the arbe page before its own scripts: marks the page as the app's,
// keeps its theme, and stands in for the clipboard. Notifications come from
// the page itself (client/desktop.js notifyChanges).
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
	// Ask from the connected page, with its cookie, so older houses can report their version too.
	window.addEventListener('load', async () => {
		try {
			const response = await fetch('/api/server')
			if (!response.ok) return
			const { release, install, commit } = await response.json()
			const version = release ?? install?.tag ?? commit?.slice(0, 7)
			if (version) await mygo.call('Desktop.RememberHouseVersion', version)
		} catch {}
	})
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
})()
