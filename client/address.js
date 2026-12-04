/**
 * A message's address: `thread/message`, the message's id alone, or a link to it (`?thread=12&message=34`). Ids are
 * counted across the whole house, so a message's own names the thread that wrote it; the thread picks which one shows
 * it, as a fork shows its parent's. Answers `{thread?, message}`, or null for anything else.
 */
export function addressOf(text) {
	const value = String(text).trim()
	const [, thread, message] = /^#?(?:(\d+)\/)?(\d+)$/.exec(value) ?? []
	if (message) return { ...(thread && { thread: Number(thread) }), message: Number(message) }
	if (!/[?&]message=\d/.test(value)) return null
	const search = new URL(value, 'http://arbe').searchParams
	const at = Number(search.get('message'))
	const id = Number(search.get('thread'))
	return Number.isInteger(at) && at > 0 ? { ...(id > 0 && { thread: id }), message: at } : null
}

/** How arbe writes an address */
export const addressText = (thread, message) => `${thread}/${message}`
