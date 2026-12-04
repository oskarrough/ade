/** Repeating a picture takes no more room for its bytes, even though the thread and its agent both keep it. */
import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import {
	answered,
	answers,
	api,
	base,
	check,
	createThread,
	dir,
	done,
	kill,
	online,
	sendEntry,
	repo,
	say,
	scriptedRunner,
	server,
	view,
} from './lib.js'

const house = await server()
const picture = readFileSync(path.join(repo, 'client/icons/512.png')).toString('base64')
const to = 'echo/echo@laptop'
await scriptedRunner(
	'laptop',
	(request) => {
		const pictures = request.messages.flatMap((message) =>
			Array.isArray(message.content) ? message.content.filter((part) => part.type === 'image') : [],
		)
		return say(
			`${pictures.filter((part) => part.data === picture && part.mimeType === 'image/png').length} pictures`,
		)
	},
	{ model: { input: ['text', 'image'] } },
)
const backupSize = async (name) => {
	const folder = path.join(dir, name)
	const made = await api('POST', '/api/backup', { folder })
	if (made.status !== 201) throw new Error(JSON.stringify(made))
	return statSync(path.join(folder, 'arbe.sqlite')).size
}
const before = await backupSize('before')
const id = await createThread('Four copies')
for (let count = 1; count <= 4; count++) {
	const sent = await api('POST', `/api/threads/${id}/entries`, {
		body: 'Same picture',
		to,
		images: [{ type: 'image', data: picture, mimeType: 'image/png' }],
	})
	if (sent.status !== 201 || !(await answered(id, count))) throw new Error(JSON.stringify(sent))
}
const growth = (await backupSize('after')) - before
check(growth < 3 * picture.length, 'the backup grows by one picture, not eight', `${growth} bytes`)

await kill(house)
await server()
await online('laptop')
const reopened = await view(id)
const at = answers(reopened).at(-1).id
const fork = (await api('POST', `/api/threads/${id}/fork`, { at })).json.id
const image = (await view(fork)).entries[0].data.images[0]
const fetched = await fetch(`${base}${image.url}`)
check(
	fetched.ok && Buffer.from(await fetched.arrayBuffer()).toString('base64') === picture,
	'the fork still shows the original picture after restart',
)
await sendEntry(fork, 'How many pictures?', to)
const replied = await answered(fork, 5)
check(
	answers(replied ?? (await view(fork))).at(-1)?.data.body === '4 pictures',
	'the forked agent still sees all four pictures after restart',
)
done()
