// Runs in the ade page before its own scripts. ade has no notifications of its
// own, so this watches the thread list the page fetches anyway and tells the
// app when a thread finishes or starts waiting for you.
;(() => {
	/** The app's runtime, which MyGo puts on every page before this runs */
	const { mygo } = /** @type {any} */ (window)
	if (!mygo) return
	// The app's own starting page has nothing of this
	if (location.protocol === 'mygo:' || location.hostname === 'mygo.localhost') return
	const cover = handover()
	const mark = () => {
		const root = document.documentElement
		root.dataset.desktop = ''
		rememberTheme(root)
		if (cover) root.append(cover)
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
	 * The theme you pinned in ade, applied before the page paints, and kept by the app for its starting page, which ade
	 * can't reach while it's down
	 */
	function rememberTheme(root) {
		let pinned = null
		try {
			pinned = localStorage.getItem('ade.theme')
		} catch {}
		if (pinned === 'light' || pinned === 'dark') root.dataset.theme = pinned
		const tell = () => mygo.call('Desktop.Theme', root.dataset.theme || '').catch(() => {})
		tell()
		new MutationObserver(tell).observe(root, { attributes: true, attributeFilter: ['data-theme'] })
	}
	/**
	 * When the app goes from its starting page into ade, it asks for `?arbe-cover`: the same "Starting ade" stays over
	 * the page until the client says it has drawn (desktop.js), then goes, at once or once it has shown long enough not
	 * to blink, and the app shows the window if it was still hidden. A client that never says so is uncovered once it
	 * has loaded.
	 */
	function handover() {
		const params = new URLSearchParams(location.search)
		if (!params.has('arbe-cover')) return null
		params.delete('arbe-cover')
		const query = params.size ? `?${params}` : ''
		history.replaceState(history.state, '', location.pathname + query + location.hash)
		const cover = document.createElement('arbe-cover')
		cover.attachShadow({ mode: 'open' }).innerHTML = `<style>
			:host {
				position: fixed; inset: 0; z-index: 2147483647;
				display: grid; place-content: center; padding: 2rem 1.5rem; text-align: center;
				background: Canvas; color: var(--ink, CanvasText);
				font: 14px / 20px var(--font-ui, system-ui, sans-serif); font-feature-settings: 'ss03';
				font-synthesis: none; -webkit-font-smoothing: antialiased; --app-region: drag;
			}
			h1 {
				font-size: 14px; line-height: 20px; font-weight: 500; margin: 0 0 0.25rem;
				display: flex; align-items: center; justify-content: center; gap: 0.5rem;
			}
			h1::before {
				content: ''; width: 0.375rem; height: 0.375rem; border-radius: 50%;
				background: var(--mute, GrayText); animation: pulse 1.6s ease-in-out infinite;
			}
			@keyframes pulse { 50% { opacity: 0.25; } }
			p { margin: 0; min-height: 16px; font-size: 12px; line-height: 16px; color: var(--mute, GrayText); }
		</style><h1>Starting ade</h1><p>Loading your threads</p>`
		let done = false
		const uncover = async () => {
			if (done) return
			done = true
			const hold = await mygo.call('Desktop.Drawn').catch(() => 0)
			setTimeout(() => {
				cover.remove()
				mygo.call('Desktop.Show').catch(() => {})
			}, hold)
		}
		addEventListener('ade:drawn', uncover, { once: true })
		document.addEventListener(
			'DOMContentLoaded',
			() => {
				if (!('drawsCover' in document.documentElement.dataset)) uncover()
			},
			{ once: true },
		)
		return cover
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
