/**
 * A person's own reply, the one thing but a dismissal that closes an agent's question. An agent's message isn't one (all
 * an agent writes carries its `conversation`, as does its answer's copy in its own thread), nor a scheduled task's run
 * posted in their name, a Stop or a `$ cmd`.
 */
export const isReply = (data) =>
	!(
		data.answer ||
		data.error ||
		data.from ||
		data.posted ||
		data.conversation ||
		data.waitingOnPerson ||
		data.scheduledTask ||
		data.wake ||
		data.stopped ||
		data.shell
	)
