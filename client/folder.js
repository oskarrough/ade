/** A runner’s home has a name of its own; older, offline rows may only have the path. */
export const homeShort = (dir, home) => {
	if (!home) return dir.replace(/^\/(home|Users)\/[^/]+/, '~')
	if (dir === home) return '~'
	return dir.startsWith(`${home}/`) || dir.startsWith(`${home}\\`)
		? `~${dir.slice(home.length)}`
		: dir
}
