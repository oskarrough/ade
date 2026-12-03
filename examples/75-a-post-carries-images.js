/** An agent can forward pictures to another thread, where both the person and the agent see them. */
import { copyFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import {
	answered,
	api,
	base,
	call,
	check,
	conversationOf,
	dir,
	done,
	postEntry,
	repo,
	say,
	scriptedRunner,
	server,
	text,
	until,
	view,
} from './lib.js'

await server({ MODULES: '+bots' })
const shots = path.join(dir, 'screenshots')
mkdirSync(path.join(shots, '@Sal'), { recursive: true })
copyFileSync(path.join(repo, 'client/icons/192.png'), path.join(shots, 'first.png'))
copyFileSync(path.join(repo, 'client/icons/512.png'), path.join(shots, '@Sal/second.png'))

let received = []
await scriptedRunner('review', (request) => {
	const latest = request.messages.at(-1)
	if (text(latest).includes('Here are the screenshots') && Array.isArray(latest.content))
		received = latest.content.filter((part) => part.type === 'image').map((part) => part.data)
	return say('Noted.')
})
await api('POST', '/api/bots', { name: 'Lens', to: 'echo/echo@review' })
await api('POST', '/api/bots', { name: 'Sal', to: 'echo/echo@review' })

const code = ['The syntax is `![](first.png)`:', '', '~~~md', '![](first.png)', '~~~'].join('\n')
await scriptedRunner('laptop', (request) =>
	text(request.messages.at(-1)).includes('Forward the screenshots to Lens.')
		? call('post', {
				title: 'Design review',
				to: 'Lens',
				body: [
					'Here are the screenshots: ![](first.png) ![](@Sal/second.png) ![](@Sal/missing.png).',
					'',
					code,
				].join('\n'),
			})
		: say('Forwarded.'),
)
const { json: scout } = await api('POST', '/api/bots', {
	name: 'Scout',
	to: { runner: 'laptop', model: 'echo/echo', dir: 'screenshots' },
})
const sent = await postEntry(scout.home, 'Forward the screenshots to Lens.', 'Scout')
if (sent.status !== 201) throw new Error(JSON.stringify(sent))
const target = await until(
	async () =>
		(await api('GET', '/api/threads')).json.find((thread) => thread.parent === scout.home)?.id,
)
if (!target) {
	const home = await view(scout.home)
	const work = await conversationOf(home, 'Scout')
	throw new Error(JSON.stringify(work.entries.flatMap((entry) => entry.model ?? []).slice(-3)))
}
const shown = (await answered(target)) ?? (await view(target))
const forwarded = shown?.entries[0]
check(
	forwarded?.data.from === scout.home && forwarded?.data.to?.join() === 'Lens',
	'a bot name in a file path does not change whom the post asks',
	JSON.stringify(forwarded?.data.to),
)
const images = forwarded?.data.images ?? []
const bytes = []
for (const image of images) {
	const response = await fetch(`${base}${image.url}`)
	if (response.ok) bytes.push(Buffer.from(await response.arrayBuffer()).toString('base64'))
}
check(
	images.map((image) => image.width).join() === '192,512' && bytes.length === 2,
	"the receiving thread shows both pictures from the poster's folder",
	JSON.stringify(images),
)
check(
	received.length === 2 && received.every((image, index) => image === bytes[index]),
	'the receiving agent is handed those same pictures',
)
const body = forwarded?.data.body ?? ''
check(
	body.startsWith('Here are the screenshots:') &&
		body.includes("(couldn't show @Sal/missing.png:") &&
		body.match(/!\[\]/g)?.length === 2 &&
		body.endsWith(code),
	'words and code stay, and a missing picture says why',
	body,
)
done()
