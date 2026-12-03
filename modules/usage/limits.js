/** Shows how much of each runner’s subscriptions is left, in Usage and the runners tool. */
import { windowOf } from './sources.js'
const providers = ['Claude', 'Codex', 'Antigravity']
const FRESH = 5 * 60_000

function summary({ provider, status, windows, fetchedAt }) {
	if (status === 'unknown') return `${provider}: unknown`
	const when = (time) => new Date(time).toISOString().slice(0, 16).replace('T', ' ') + 'Z'
	const limits = windows.map(
		({ label, remaining, resetsAt }) =>
			`${label} ${remaining}% left (${resetsAt ? `resets ${when(resetsAt)}` : 'reset unknown'})`,
	)
	return `${provider}: ${status === 'stale' ? 'stale, ' : ''}${limits.join(', ')} as of ${when(fetchedAt)}`
}

export function limits({ runners, known, feed }) {
	const cache = new Map()
	async function snapshot(runner, abortSignal = undefined) {
		const connection = runners.connectionId(runner)
		const last = cache.get(runner)
		const state =
			last && (!connection || connection === last.connection)
				? last
				: { connection, checked: 0, rows: new Map() }
		cache.set(runner, state)
		const started = Date.now()
		if (connection && started >= state.checked + FRESH) {
			const timeout = AbortSignal.timeout(10_000)
			const signal = abortSignal ? AbortSignal.any([abortSignal, timeout]) : timeout
			const result = await runners.call(runner, { op: 'usage' }, { signal }).catch(() => null)
			abortSignal?.throwIfAborted()
			// Each reader can cancel its own call. An older reply cannot overwrite a newer check.
			if (started >= state.checked) {
				state.checked = started
				for (const provider of providers) {
					const found = result?.[provider]
					const windows = Array.isArray(found)
						? found.flatMap((item) => windowOf(item?.label, item?.remaining, item?.resetsAt))
						: []
					if (windows.length)
						state.rows.set(provider, { fetchedAt: started, windows, status: 'current' })
					else if (state.rows.has(provider)) state.rows.get(provider).status = 'stale'
				}
			}
		}
		return providers.map((provider) => {
			const row = state.rows.get(provider)
			if (!row) return { runner, provider, fetchedAt: null, windows: [], status: 'unknown' }
			const stale =
				!runners.isOnline(runner) ||
				row.windows.some((window) => window.resetsAt && window.resetsAt <= Date.now())
			return { runner, provider, ...row, status: stale ? 'stale' : row.status }
		})
	}
	const all = async () =>
		(await Promise.all(Object.keys(await known()).map((name) => snapshot(name)))).flat()
	feed.define('usage-limits', { keyOf: (row) => `${row.runner}:${row.provider}`, all })
	setInterval(() => {
		if (feed.hasSubscribers('usage-limits')) feed.touch('usage-limits')
	}, 60_000).unref()
	return {
		runner() {
			feed.touch('usage-limits')
		},
		async limitsLine(name, signal) {
			return (await snapshot(name, signal)).map(summary).join('; ')
		},
		all,
	}
}
