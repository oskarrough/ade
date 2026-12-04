/**
 * The inbox: what needs you, in the threads' place. It opens with one sentence: how much waits on you, how much
 * finished, how much still works. Then what waits: every open question agents asked with `ask_person`, shared by
 * everyone on the server, one line each, its name (the question's first line), its thread and when; a tap opens it
 * whole, one at a time: who asked, the thread's recap line, the rest of the question as the thread shows it, and the
 * thread's own composer under it, which answers that question, or Dismiss, which closes it unanswered. Then answers
 * to something a person said there you haven't read, as when you answered a question with one of your own, then runs that
 * failed in threads you wrote in. Under those, what finished: an answer you haven't read is one line, its thread and
 * how the answer starts, which a tap opens in its thread, at the answer. Failures and answers are the thread list's
 * own, each row's `unread`: opening the thread clears one, and dismissing a failure marks it read, for you alone.
 */
import html from '@solidjs/html'
import { createSignal, For, Show, untrack } from 'solid-js'
import {
	askerOf,
	colorOf,
	homeOf,
	isPerson,
	tintOf,
	current,
	dismiss,
	failures,
	feedItem,
	followThread,
	hrefOf,
	inbox,
	markRead,
	openThread,
	server,
	threadRows,
	titleOf,
	unread,
	waits,
} from './server.js'
import { Body, Clamp, Images, links, showMessage } from './thread.js'
import { authorLabel } from './agent.js'
import { Composer } from './composer.js'
import { topicsOf } from './recap.js'
import { inline, nameAt, questionName } from './markdown.js'
import { Notice, report } from './notice.js'
import { Stamp } from './time.js'
import { Icon } from './icons.js'
import { Dot } from './dot.js'

/** The open threads with an answer you haven't read to something a person said: the conversation you're in, at the top */
const replies = () => unread().filter((row) => row.unread.toPerson && !row.unread.failed)
/** The open threads with any other answer you haven't read */
const finished = () => unread().filter((row) => !row.unread.toPerson && !row.unread.failed)

/** The question open in the inbox, by its thread and message id: one at a time */
const [opened, setOpened] = createSignal(null)

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten']
const count = (number) => WORDS[number] ?? String(number)

const IDLE_WORKING = [
	'Nothing is waiting on you.',
	'Nothing needs you right now.',
	'Your turn can wait.',
	'The ball is in their court.',
	'Nobody has asked you anything.',
	'You are not the bottleneck.',
	'The work is out of your hands for now.',
	"You've answered everything.",
	"They're on it.",
	"You're caught up.",
	'Your desk is clear.',
	"They'll knock when they need you.",
	'Your silence is holding nothing up.',
	"The errands are running. You needn't.",
	'The familiars are at their work.',
	'Everything is in hand. Not yours, for once.',
	'The spells are cast. Now they simmer.',
	'Work proceeds. It does not require supervision, only patience.',
	'The road goes ever on. Without you, briefly.',
	'A watched thread never finishes.',
	"They'll arrive precisely when they mean to.",
	"Nothing's on fire. I checked.",
	'Second breakfast is not out of the question.',
	'Go look out of a window.',
	'Stand up. Nobody will mind.',
	'Plenty happening, none of it yours.',
	'Think your own thoughts for a while.',
	"Nobody's waiting. Make the most of it.",
	'All is proceeding as foreseen. Roughly.',
	'And now for something completely different: nothing.',
	'Not every hour needs a decision.',
	'Nothing requires your seal.',
	'The machinery hums. You may leave it to hum.',
	'No summons. Carry on.',
	'Clean slate.',
]

const IDLE_QUIET = [
	'Nothing is waiting on you, and nothing is running.',
	"Everything's done. Even the bots.",
	'The house is quiet.',
	'All threads at rest.',
	'Nothing running. Nothing owed.',
	'The candles are out. The work is done.',
	'Even the familiars are asleep.',
	'This inbox is no more. It has ceased to be. It is empty.',
	'Calm waters.',
	'A blank page, if you want one.',
	'Done is a fine place to be.',
	'Nothing in, nothing out.',
	'The fellowship has disbanded for the evening.',
	'Not all who wander are behind on email.',
	"Go outside. It'll keep.",
]

const lastLine = { working: '', quiet: '' }
/** A line for each kind of empty inbox, new on every visit and never the one before */
function idleLines() {
	const pick = (lines, key) => {
		const options = lines.filter((line) => line !== lastLine[key])
		return (lastLine[key] = options[Math.floor(Math.random() * options.length)])
	}
	return { working: pick(IDLE_WORKING, 'working'), quiet: pick(IDLE_QUIET, 'quiet') }
}

/** The page in a sentence, as a colleague would say it */
function brief(idle) {
	const waiting = waits()
	const answered = replies().length
	const done = finished().length
	const working = threadRows().open.filter((row) => row.status === 'working').length
	return [
		waiting
			? `${count(waiting)} ${waiting === 1 ? 'thing is' : 'things are'} waiting on you.`
			: working
				? idle.working
				: idle.quiet,
		answered ? `${count(answered)} ${answered === 1 ? 'reply' : 'replies'}.` : '',
		done ? `${count(done)} finished.` : '',
		working ? `${count(working)} still working.` : '',
	]
		.filter(Boolean)
		.join(' ')
}

export function Inbox() {
	const idle = idleLines()
	return html`
		<article class="thread current inbox" aria-label="Inbox">
			<header>
				<h2 class="title">
					<button type="button" class="ghost thread-name">
						<span>${() => (waits() ? `Inbox ${waits()}` : 'Inbox')}</span>
					</button>
				</h2>
				<button
					type="button"
					class="close"
					title="Back to the thread"
					aria-label="Close"
					onClick=${() => openThread(current())}
				>
					<${Icon} name="close" />
				</button>
			</header>
			<ul>
				<li class="room"><${Notice} /></li>
				<li class="brief">${() => brief(idle)}</li>
				<${For} each=${() => inbox} keyed=${(item) => `${item.thread} ${item.question.id}`}>
					${(item) => html`<${Question} item=${item} />`}
				<//>
				<${For} each=${replies} keyed=${(row) => row.id}>
					${(row) => html`<${Finished} row=${row} reply />`}
				<//>
				<${For} each=${failures} keyed=${(row) => row.id}>
					${(row) => html`<${Failed} row=${row} />`}
				<//>
				<${Show} when=${() => finished().length}>
					<li class="band"><h3>Finished</h3></li>
				<//>
				<${For} each=${finished} keyed=${(row) => row.id}>
					${(row) => html`<${Finished} row=${row} />`}
				<//>
			</ul>
		</article>
	`
}

/** An item's first line: its thread as the link that opens it, who, when, and the way to put it aside; under a row,
 * which already names the thread and when, only who */
function Meta(props) {
	const thread = untrack(() => props.thread)
	return html`
		<small class="meta">
			${() => props.children}
			<${Show} when=${() => !props.row}>
				<span class="title"
					><a
						class="thread-link"
						href=${hrefOf(thread)}
						onClick=${(event) => followThread(event, thread)}
						>${() => titleOf(thread)}</a
					>,</span
				> <//
			><span
				title=${() => props.data.author}
				style=${() => tintOf(homeOf(props.data)) || (isPerson(props.data.author) ? colorOf(props.data.author) : '')}
				>${() => authorLabel(props.data.author)}</span
			>${() => props.says ?? ''}<${Show} when=${() => !props.row}
				>${', '}<${Stamp} time=${() => props.data.createdAt && Date.parse(props.data.createdAt)}
			/><//>
			<button
				type="button"
				class="ghost small dismiss"
				title=${() => props.dismiss}
				onClick=${() => props.onDismiss().catch(report)}
			>
				Dismiss
			</button>
		</small>
	`
}

/** One question as a line, its name, thread and when; a tap opens it whole: who asked, the recap's line, the rest of
 * the question, then your answer */
function Question(props) {
	const thread = untrack(() => props.item.thread)
	const id = untrack(() => props.item.question.id)
	const data = () => props.item.question.data
	const name = () => questionName(data().body) || 'A question'
	const key = `${thread} ${id}`
	const open = () => opened() === key
	return html`
		<li class=${() => ({ question: true, open: open() })} data-thread=${thread} data-question=${id}>
			<div class="line">
				<${Dot} state="blocked" />
				<button
					type="button"
					class="ghost in"
					title=${() => (open() ? 'Fold the question' : 'Open the question')}
					aria-expanded=${() => String(open())}
					onClick=${() => setOpened((was) => (was === key ? null : key))}
				>
					${name}
				</button>
				<a
					class="thread-link"
					href=${hrefOf(thread)}
					onClick=${(event) => followThread(event, thread)}
					>${() => titleOf(thread)}</a
				>
				<small><${Stamp} time=${() => data().createdAt && Date.parse(data().createdAt)} /></small>
			</div>
			<${Show} when=${open}>
				<${Meta}
					thread=${thread}
					onDismiss=${(_e) => dismiss(props.item)}
					data=${data}
					row
					says=" asks"
					dismiss="Close this question without answering it"
				/>
				<${Show} when=${() => server().modules.includes('recap')}>
					<${RecapLine} thread=${thread} />
				<//>
				<${Show} when=${() => nameAt(data().body).rest}>
					<${Body} data=${() => ({ ...data(), body: nameAt(data().body).rest })} />
				<//>
				<${Images} images=${() => data().images} />
				<${Composer}
					thread=${() => thread}
					inbox
					re=${() => id}
					question=${name}
					asks=${() => askerOf(props.item)}
				/>
			<//>
		</li>
	`
}

/** A failed run in a thread you wrote in: its dot, thread, who, when, and how the error starts; opening the thread clears it */
function Failed(props) {
	const thread = untrack(() => props.row.id)
	/** An error is shown as the words it is, never as Markdown */
	const data = () => ({ ...props.row.unread, body: props.row.unread.opening, error: true })
	return html`
		<li class="question" data-thread=${thread}>
			<${Meta}
				thread=${thread}
				onDismiss=${(_e) => markRead(thread)}
				data=${data}
				says=" failed"
				dismiss="Mark it read"
			>
				<${Dot} state="error" />
			<//>
			<${Clamp}><${Body} data=${data} /><//>
		</li>
	`
}

/** An answer you haven't read, in a thread you wrote in, on one line: its thread, how the answer starts, and when; a tap
 * on the line opens the thread at the answer. One to something a person said (`reply`) reads in ink, as a question does */
function Finished(props) {
	const thread = untrack(() => props.row.id)
	const answer = () => props.row.unread
	return html`
		<li class=${() => ({ finished: true, reply: Boolean(props.reply) })} data-thread=${thread}>
			<div class="line">
				<${Dot} state="done" />
				<a
					class="thread-link"
					href=${hrefOf(thread)}
					onClick=${(event) => followThread(event, thread)}
					>${() => titleOf(thread)}</a
				>
				<button
					type="button"
					class="ghost in"
					title="Read it in its thread"
					onClick=${() => showMessage(thread, answer().id)}
				>
					${() => answer().opening.replace(/\s+/g, ' ').trim() || 'An answer with no words'}
				</button>
				<small
					><${Stamp} time=${() => answer().createdAt && Date.parse(answer().createdAt)}
				/></small>
			</div>
		</li>
	`
}

/** Where the thread stands, in one line: the recap's newest open topic, else its newest */
function RecapLine(props) {
	const page = feedItem(() => `recap/${props.thread}`)
	const line = () => {
		const topics = topicsOf(page()?.page ?? '')
		return (topics.findLast((topic) => !topic.done) ?? topics.at(-1))?.text
	}
	return html`
		<${Show} when=${line}>
			<p class="mute recap-line" innerHTML=${() => inline(line(), links)}></p>
		<//>
	`
}
