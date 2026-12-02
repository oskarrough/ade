/**
 * Agents can leave a question for a person; it waits on them while the agent goes on with its own work. A thread can
 * hold several at once, each open until a person answers it, with a message that names it in `re`, or dismisses it. A
 * person's other messages in the thread leave it open, and so does every agent's message, the asker's or another's,
 * and a scheduled task's run posted in a person's name. Every open question also lists in one inbox, answered from
 * there. On by default; MODULES=-inbox turns it off.
 *
 * `GET /api/inbox` answers what needs you, most pressing first. Open questions, newest first, one item each:
 * `{thread, kind: 'question', question, asker}`, `question` being the `ask_person` message as the thread holds it and
 * `asker` the conversation of the agent that asked, whom an answer goes to. The agent that asked can also take one back
 * (`ask_person {withdraw}`, once the answer reached it another way). Everyone sees them; the trail says who answered,
 * dismissed or withdrew each. Then, for you alone and only in threads you wrote in, the ones the sidebar dots as failed
 * or unread, newest first: `{thread, kind: 'failed' | 'answered', message}`, the message behind it. Those leave once you
 * read the thread (`POST /api/threads/:id/read`), which is also how to dismiss one. `POST /api/threads/:id/inbox
 * {dismiss: <message id>}` closes that question without answering it, if it's still open (else it answers
 * `{dismissed: null}`). The thread keeps its dismissed questions' ids, so every device agrees.
 */
import { num, obj, opt, str } from '@earendil-works/pi-schema'
import { defineExtension, defineTool } from '@earendil-works/pi-durable'
import { writtenTo } from '../lib/util.js'
import { isReply } from '../client/reply.js'

export const on = true

export function server(core) {
	const askPerson = defineTool({
		name: 'ask_person',
		description:
			'Leave the person what only they can do: a decision, an approval, or a step like a login or a secret only they hold. Returns at once; their answer arrives later as a message that names this question. Each question waits in their inbox until they answer or dismiss it, beside any others. If they dismissed it and it still matters, ask again.\n\n' +
			'They read it days later in the inbox, alone: no thread, no memory of this work. Write it to stand by itself:\n' +
			'- First line, its name: Do, Choose or Approve and one to three words, like "Choose: cache size".\n' +
			"- What's being decided, and what waits on the answer.\n" +
			"- The options or the exact change, shown, not referred to: the words, command or setting as it would be, a change they'd see as Before and After, a link to look at.\n" +
			'- Your pick, and why, in a line.\n' +
			'Leave out ids, paths, commit hashes, how you got here, and anything that points back ("the above", "option B from earlier").\n\n' +
			'If their answer reached you another way, say in another thread, take your question back with `withdraw` instead of `body`.',
		parameters: obj({
			body: opt(
				str({
					description:
						'The question as described: its name on the first line, then what they need to answer it cold',
				}),
			),
			withdraw: opt(
				str({
					description:
						'Instead of a body: takes back your question still open in this thread, saying in a few words why, like "answered in thread 12". Only the agent that asked can.',
				}),
			),
			question: opt(
				num({
					description:
						'With withdraw, which of your open questions, by the number asking gave it; else your newest',
				}),
			),
		}),
		replay: 'safe',
		execute: async ({ body, withdraw, question }, api) => {
			if (withdraw !== undefined && body !== undefined)
				throw new Error('Give a body to ask, or withdraw to take a question back, not both')
			if (withdraw !== undefined) return unask(withdraw, question, api)
			if (!body?.trim()) throw new Error('body is required')
			const { thread, key } = await core.home(api.conversationId)
			const author = writtenTo(await core.agentOf(api.conversationId, key))
			return core.once(`ask_person ${api.taskId}`, 'ask_person', async (tx) => {
				const entry = await core.post(
					tx,
					thread,
					{ author, body: body.trim(), waitingOnPerson: true, conversation: api.conversationId },
					{ member: true },
				)
				return {
					output: [
						{
							type: 'text',
							text: `Asked (question ${entry.entry}). It waits in their inbox and in this thread until they answer or dismiss it. Go on with whatever does not depend on the answer, or end your turn; their answer arrives as a message that names it.`,
						},
					],
				}
			})
		},
	})

	/** A question's inbox item: it, and the conversation of the agent that asked, whom an answer from the inbox goes to */
	async function questionItem(thread, row, question) {
		const key = await core.writerKey(row, question.data)
		const asker = (key && row.agents[key]?.conversation) ?? null
		const askerTo = asker ? await core.agentOf(asker, key) : null
		return { thread, kind: 'question', question, asker, askerTo }
	}

	/**
	 * Takes back one of the thread's open questions the agent calling asked, `question` or else its newest: a message
	 * that `withdraws` it, which closes it as an answer would, and a trail step that says who withdrew it and why, never
	 * that it was answered.
	 */
	async function unask(why, question, api) {
		if (!why.trim()) throw new Error('withdraw says why, in a few words')
		const { thread, key } = await core.home(api.conversationId)
		const author = writtenTo(await core.agentOf(api.conversationId, key))
		const row = await core.thread(thread)
		const open = await openQuestions(thread, row)
		const mine = []
		for (const one of open) if ((await core.writerKey(row, one.data)) === key) mine.push(one)
		const found = question === undefined ? mine.at(-1) : mine.find((one) => one.id === question)
		return core.once(`ask_person ${api.taskId}`, 'ask_person', async (tx) => {
			if (!found)
				throw new Error(
					open.length
						? 'Only the agent that asked a question can withdraw it'
						: 'No question is open in this thread',
				)
			await core.post(
				tx,
				thread,
				{ author, body: why.trim(), withdraws: found.id, conversation: api.conversationId },
				{ member: true },
			)
			await core.trailed(tx, thread, found.id, 'question-withdrawn', {
				by: author,
				why: why.trim(),
			})
			return {
				output: [
					{
						type: 'text',
						text: 'Withdrawn. The thread no longer waits on them, and the question left their inbox.',
					},
				],
			}
		})
	}

	/**
	 * What a thread holds for `reader`, if anything; an archived one holds nothing. Its open questions, oldest first.
	 * Else, as the sidebar's dots say it and only where they wrote: its last run failed (`error`) or its answer they
	 * haven't read (`done`), with the message behind it, which leaves once they read the thread.
	 */
	async function itemsOf(thread, reader, work) {
		const row = await core.thread(thread)
		if (!row || row.hidden) return []
		const facts = await core.factsOf(thread)
		const questions = !facts || facts.question ? await openQuestions(thread, row) : []
		if (questions.length)
			return Promise.all(questions.map((question) => questionItem(thread, row, question)))
		const jobs = work.filter((job) => job.thread === thread)
		if (!reader || !['done', 'error'].includes(await core.statusOf(thread, jobs, reader))) return []
		// As the status reads it: a `$ cmd` someone stopped is neither an answer nor a failure
		const message = await core.latestMessage(
			thread,
			({ data }) =>
				Boolean(data.answer || data.error || data.shell) && data.shell?.error !== 'stopped',
		)
		const failed = Boolean(message?.data.error || message?.data.shell?.error)
		// Your own `$ cmd` that ran fine is nothing to read
		if (!failed && !message?.data.answer) return []
		return [{ thread, kind: failed ? 'failed' : 'answered', message }]
	}
	const KINDS = ['question', 'failed', 'answered']
	const time = (item) => (item.question ?? item.message).data.createdAt ?? ''
	/** A question is its own row, in each thread that shows it, a fork too; a failure or an answer its thread's */
	const keyOf = (item) =>
		item.kind === 'question'
			? `question ${item.thread} ${item.question.id}`
			: `${item.kind} ${item.thread}`

	/** Every thread's, most pressing first: questions, failed runs, then answers, each newest first */
	const list = async (reader) => {
		const work = await core.work()
		const items = await Promise.all(core.threadIds().map((thread) => itemsOf(thread, reader, work)))
		return KINDS.flatMap((kind) =>
			items
				.flat()
				.filter((item) => item.kind === kind)
				.sort((a, b) => (time(a) < time(b) ? 1 : -1)),
		)
	}
	core.feed.define('inbox', {
		perViewer: true,
		keyOf,
		all: list,
		/** A touched thread's items, and nothing under the keys it had before but those */
		rows: async (threads, reader, _param, _query, state) => {
			const work = await core.work()
			const touched = new Set(threads)
			const items = (
				await Promise.all(threads.map((thread) => itemsOf(thread, reader, work)))
			).flat()
			const now = new Map(items.map((item) => [keyOf(item), item]))
			const gone = [...state.rows.entries()]
				.filter(([key, { row }]) => touched.has(row.thread) && !now.has(key))
				.map(([key]) => [key, null])
			return [...now, ...gone]
		},
		match: core.threadMatch,
	})

	async function serve(threadId, _query, body, reader) {
		if (threadId === undefined) {
			if (body !== undefined) throw new Error('Dismiss a question in its thread')
			return list(reader)
		}
		if (!Number.isInteger(body?.dismiss)) throw new Error('dismiss is the question message id')
		await core.conversation(threadId)
		const open = (await openQuestions(threadId, await core.thread(threadId))).some(
			(question) => question.id === body.dismiss,
		)
		return core.once(
			core.scopedKey(`dismiss ${threadId}`, body.key),
			`dismiss ${threadId}`,
			async (tx) => {
				const row = await core.threadIn(tx, threadId)
				if (!open || row.dismissed.includes(body.dismiss)) return { dismissed: null }
				row.dismissed.push(body.dismiss)
				await core.trailed(tx, threadId, body.dismiss, 'question-dismissed', {
					by: reader,
				})
				return { dismissed: body.dismiss }
			},
		)
	}

	/**
	 * The thread's open questions, oldest first: each `ask_person` message no person has answered (isReply, naming it in
	 * `re`), its asker didn't withdraw (`withdraws`), and none dismissed. Read from the thread's messages kept in
	 * memory, newest first, so an answer is seen before its question.
	 */
	async function openQuestions(id, row) {
		const answered = new Set()
		const open = []
		await core.latestMessage(id, (entry) => {
			if (entry.data.withdraws !== undefined) answered.add(entry.data.withdraws)
			else if (isReply(entry.data)) for (const asked of entry.data.re ?? []) answered.add(asked)
			else if (
				entry.data.waitingOnPerson === true &&
				!answered.has(entry.id) &&
				!row.dismissed.includes(entry.id)
			)
				open.push(entry)
			return false
		})
		return open.reverse()
	}
	/** Each thread with a question no person answered in it and its asker didn't withdraw, from the read model's
	 * tables; one dismissed counts, which `openQuestions` then reads */
	const unanswered = (all) =>
		all(
			`select distinct asked.thread_id as id from arbe_messages asked
			where asked.kind = 'question'
				and not exists (select 1 from arbe_replies reply join arbe_messages answer on answer.id = reply.message_id
					where reply.to_id = asked.id and answer.thread_id = asked.thread_id and answer.kind in ('said', 'withdrew'))`,
		).map((row) => row.id)

	/** A person's answer: the trail says who answered each question it names */
	async function posted(tx, threadId, entry) {
		if (!isReply(entry.data)) return
		for (const asked of entry.data.re ?? [])
			await core.trailed(tx, threadId, asked, 'question-answered', {
				by: entry.data.author,
			})
	}

	return {
		extension: defineExtension({
			name: 'arbe.inbox',
			tools: [askPerson],
			sections: [
				{
					key: 'inbox',
					tag: false,
					render: () =>
						"Use ask_person for any decision only the person can make, not only when you're stuck. Write it for someone coming in cold. Never ask what the code or this conversation already answers, and don't ask it again in your answer.",
				},
			],
		}),
		serve,
		openQuestions,
		unanswered,
		posted,
	}
}
