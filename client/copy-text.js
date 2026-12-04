export async function copyText(text) {
	if (navigator.clipboard) return navigator.clipboard.writeText(text)
	// Plain HTTP has no Clipboard API. Use the copy event without moving the user's selection.
	const write = (event) => {
		event.clipboardData.setData('text/plain', text)
		event.preventDefault()
	}
	document.addEventListener('copy', write)
	try {
		if (!document.execCommand('copy')) throw new Error('Couldn’t copy to the clipboard.')
	} finally {
		document.removeEventListener('copy', write)
	}
}
