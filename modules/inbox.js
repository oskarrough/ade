/**
 * Agents can leave a question for a person; the thread waits on them until a person replies, while the agent
 * goes on with its own work. A thread holds one open question: a newer one, whoever asks it, replaces the older one. Every open question also lists in one inbox,
 * answered from there. On by default; MODULES=-inbox turns it off.
 *
 * `GET /api/inbox` answers what needs you, most pressing first. Open questions, newest first:
 * `{thread, kind: 'question', question, asker}`, `question` being the thread's `ask_person` message as the thread holds
 * it and `asker` the conversation of the agent that asked, whom an answer goes to. A question stays until a person
 * replies in its thread (isReply) or dismisses it, or the agent that asked withdraws it (`ask_person {withdraw}`, once the
 * answer reached it another way): no other agent's message closes it, the asker's or another's, nor a scheduled
 * task's run posted in a person's name. Everyone sees it; the trail says who answered or withdrew it. Then, for you alone and only in threads you
 * wrote in, the ones the sidebar dots as failed or unread, newest first: `{thread, kind: 'failed' | 'answered', message}`,
 * the message behind it. Those leave once you read the thread (`POST /api/threads/:id/read`), which is also how to
 * dismiss one. `POST /api/threads/:id/inbox {dismiss: <message id>}` hides that question without
 * answering, if it's still the open one (else it answers `{dismissed: null}`); the thread's next question shows again. The dismissal is kept on the thread, so every device agrees.
 */
import { obj, opt, str } from '@earendil-works/pi-schema'
import { defineExtension, defineTool } from '@earendil-works/pi-durable'
import { writtenTo } from '../lib/util.js'
import { isReply } from '../client/reply.js'

export const on = true

export function server(core) {
	const askPerson = defineTool({
		name: 'ask_person',
		description:
			"Leave the person a decision only they can make. Returns at once; their reply arrives later as a message. The question waits in their inbox and in this thread until they answer or dismiss it; a newer ask_person in this thread, yours or another agent's, replaces it. If they dismissed it and it still matters, ask again instead of saying it's in their inbox. " +
			'If their answer reached you another way, say in another thread, take your open question back with `withdraw` instead of `body`, so the thread stops waiting on them.',
		parameters: obj({
			body: opt(
				str({
					description:
						'The question first, then one to three plain sentences on what it affects and what you know, then the options if there are any, with the one you recommend',
				}),
			),
			withdraw: opt(
				str({
					description:
						'Instead of a body: takes back your question still open in this thread, saying in a few words why, like "answered in thread 12". Only the agent that asked can.',
				}),
			),
		}),
		replay: 'safe',
		execute: async ({ body, withdraw }, api) => {
			if (withdraw !== undefined && body !== undefined)
				throw new Error('Give a body to ask, or withdraw to take a question back, not both')
			if (withdraw !== undefined) return unask(withdraw, api)
			if (!body?.trim()) throw new Error('body is required')
			const { thread, key } = await core.home(api.conversationId)
			const author = writtenTo(await core.agentOf(api.conversationId, key))
			return core.once(`ask_person ${api.taskId}`, 'ask_person', async (tx) => {
				await core.post(
					tx,
					thread,
					{ author, body: body.trim(), waitingOnPerson: true, conversation: api.conversationId },
					{ member: true },
				)
				return {
					output: [
						{
							type: 'text',
							text: 'Asked. It waits in their inbox and in this thread until they answer or dismiss it. Go on with whatever does not depend on the answer, or end your turn; their reply arrives as a message.',
						},
					],
				}
			})
		},
	})

	/**
	 * Takes back the thread's open question, if the agent calling asked it: a message that `withdraws` it, which closes
	 * it as a person's reply would, and a trail step that says who withdrew it and why, never that it was answered.
	 */
	async function unask(why, api) {
		if (!why.trim()) throw new Error('withdraw says why, in a few words')
		const { thread, key } = await core.home(api.conversationId)
		const author = writtenTo(await core.agentOf(api.conversationId, key))
		return core.once(`ask_person ${api.taskId}`, 'ask_person', async (tx) => {
			const row = await core.threadIn(tx, thread)
			const question = await openQuestion(thread, row, tx)
			if (!question) throw new Error('No question is open in this thread')
			if ((await core.writerKey(row, question.data)) !== key)
				throw new Error('Only the agent that asked the open question can withdraw it')
			await core.post(
				tx,
				thread,
				{ author, body: why.trim(), withdraws: question.id, conversation: api.conversationId },
				{ member: true },
			)
			await core.trailed(tx, thread, question.id, 'question-withdrawn', {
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
	 * What a thread holds for `reader`, if anything; an archived one holds nothing. Its open question, unless it was
	 * dismissed. Else, as the sidebar's dots say it and only where they wrote: its last run failed (`error`) or its
	 * answer they haven't read (`done`), with the message behind it, which leaves once they read the thread.
	 */
	async function itemOf(thread, reader, work) {
		const row = await core.thread(thread)
		if (!row || row.hidden) return undefined
		const facts = await core.factsOf(thread)
		const question = (!facts || facts.question) && (await openQuestion(thread, row))
		if (question) {
			if (question.id === row.dismissed) return undefined
			/** The conversation of the agent that asked, whom an answer from the inbox goes to */
			const key = await core.writerKey(row, question.data)
			const asker = (key && row.agents[key]?.conversation) ?? null
			const askerTo = asker ? await core.agentOf(asker, key) : null
			return { thread, kind: 'question', question, asker, askerTo }
		}
		const jobs = work.filter((job) => job.thread === thread)
		if (!reader || !['done', 'error'].includes(await core.statusOf(thread, jobs, reader)))
			return undefined
		// As the status reads it: a `$ cmd` someone stopped is neither an answer nor a failure
		const message = await core.latestMessage(
			thread,
			({ data }) =>
				Boolean(data.answer || data.error || data.shell) && data.shell?.error !== 'stopped',
		)
		const failed = Boolean(message?.data.error || message?.data.shell?.error)
		// Your own `$ cmd` that ran fine is nothing to read
		if (!failed && !message?.data.answer) return undefined
		return { thread, kind: failed ? 'failed' : 'answered', message }
	}
	const KINDS = ['question', 'failed', 'answered']
	const time = (item) => (item.question ?? item.message).data.createdAt ?? ''

	/** Every thread's, most pressing first: questions, failed runs, then answers, each newest first */
	const list = async (reader) => {
		const work = await core.work()
		const items = await Promise.all(core.threadIds().map((thread) => itemOf(thread, reader, work)))
		return KINDS.flatMap((kind) =>
			items.filter((item) => item?.kind === kind).sort((a, b) => (time(a) < time(b) ? 1 : -1)),
		)
	}
	core.feed.define('inbox', {
		perViewer: true,
		keyOf: (item) => `${item.kind} ${item.thread}`,
		all: list,
		/** A touched thread's item under its kind, and nothing under the others */
		rows: async (threads, reader) => {
			const work = await core.work()
			const items = await Promise.all(threads.map((thread) => itemOf(thread, reader, work)))
			return threads.flatMap((thread, index) =>
				KINDS.map((kind) => [
					`${kind} ${thread}`,
					items[index]?.kind === kind ? items[index] : null,
				]),
			)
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
		// Only the question still open: a late dismissal of an older one must not hide a newer one
		return core.once(
			core.scopedKey(`dismiss ${threadId}`, body.key),
			`dismiss ${threadId}`,
			async (tx) => {
				const row = await core.threadIn(tx, threadId)
				if ((await openQuestion(threadId, row, tx))?.id !== body.dismiss) return { dismissed: null }
				row.dismissed = body.dismiss
				return { dismissed: body.dismiss }
			},
		)
	}

	/**
	 * The thread's open question: its newest `ask_person` message, unless a person has replied since (isReply) or its
	 * asker withdrew it (`withdraws`). With
	 * `tx`, read in that commit; with `before`, as it stood before that message.
	 */
	async function openQuestion(id, _row, tx, before = Infinity) {
		const found = await core.latestMessage(
			id,
			({ id, data }) =>
				id < before &&
				(data.waitingOnPerson === true || isReply(data) || data.withdraws !== undefined),
			undefined,
			tx,
		)
		return found?.data.waitingOnPerson === true ? found : undefined
	}
	/** Each thread whose newest question is open, as `openQuestion` finds it, from the read model's tables: no person
	 * replied after it, which there is a message said, not a `$ cmd`, and its asker didn't withdraw it */
	const openQuestions = (all) =>
		all(
			`select asked.thread_id as id from arbe_messages asked
			where asked.kind = 'question'
				and asked.id = (select max(id) from arbe_messages where thread_id = asked.thread_id and kind = 'question')
				and not exists (select 1 from arbe_messages later where later.thread_id = asked.thread_id and later.id > asked.id
					and (later.kind = 'said' and later.command is null or later.kind = 'withdrew'))`,
		).map((row) => row.id)

	/**
	 * When a person's reply closes a question, the trail says who. Reading the thread's other entries can't happen in
	 * the same commit as this one's write, so it's done after, in a commit of its own.
	 */
	function posted(tx, threadId, entry) {
		if (!isReply(entry.data)) return
		core.afterCommit(tx, () =>
			core
				.commit((fresh) => noteClosed(fresh, threadId, entry))
				.catch((error) => console.error(`inbox: thread ${threadId}: ${error.message}`)),
		)
	}

	async function noteClosed(tx, threadId, entry) {
		const question = await openQuestion(threadId, undefined, tx, entry.id)
		if (question)
			await core.trailed(tx, threadId, question.id, 'question-answered', { by: entry.data.author })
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
		openQuestion,
		openQuestions,
		posted,
	}
}
