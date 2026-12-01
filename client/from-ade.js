/** This device's choices from before arbe was called ade, kept under `ade.…`, moved to `arbe.…` before anything reads them */
for (const key of Object.keys(localStorage))
	if (key.startsWith('ade.')) {
		const now = `arbe.${key.slice('ade.'.length)}`
		if (localStorage.getItem(now) === null)
			localStorage.setItem(now, localStorage.getItem(key) ?? '')
		localStorage.removeItem(key)
	}
