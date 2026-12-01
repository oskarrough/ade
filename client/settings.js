/** The server's settings, as sections: People and Devices for the owner, the bots', memory's and the director's
 * options, every module on or off, and About arbe. Saving restarts the server. */
import html from '@solidjs/html'
import { createSignal, createStore, For, onSettled, Show, snapshot } from 'solid-js'
import { me, openUsage, restart, restarting, runners, server, setChat } from './server.js'
import { Devices, forgetLink, invited, loadInvites, People } from './people.js'
import { ModelPicker } from './model-picker.js'
import { Sections } from './sections.js'
import { agentTo, formatAgent, writtenTo } from './agent.js'
import { busy, Busy } from './busy.js'
import { Popover } from './popover.js'
import { Switch } from './dot.js'
import { aboutModule } from './markdown.js'
import { Icon } from './icons.js'
import { VersionRows, WhatChanged } from './version.js'
import { Feedback } from './feedback.js'
import { Runners } from './runner.js'
import { joinHouse } from './desktop.js'

let openPage
/** Opens Settings on What changed, from Jump */
export const openVersion = () => openPage?.('changes')
/** Opens Settings on Runners, from the list's foot and Jump */
export const openRunners = () => openPage?.('runners')
/** Opens Settings on Send feedback, from Jump */
export const openFeedback = () => openPage?.('feedback')

/** Where the environment holds a setting, said once beside what it holds */
const lockNote = (variable) => `Locked by ${variable} in the server’s environment.`

export function Settings() {
	let panel
	// The open section or page, '' for the list
	const [open, setOpen] = createSignal('')
	openPage = (page) => {
		setOpen(page)
		if (!panel.matches(':popover-open')) panel.showPopover()
	}
	// One module open at a time: its whole description
	const [expanded, setExpanded] = createSignal('')
	const expand = (module) => setExpanded((name) => (name === module.name ? '' : module.name))
	const all = () => [
		...server().modules.map((name) => ({ name, on: true })),
		...(server().off ?? []).map((name) => ({ name, on: false })),
	]
	const owns = () => me() === server().settings?.owner
	const invitesOn = () => draft.invites ?? Boolean(server().settings?.invites)
	const overridden = (name) => server().settings?.overrides.includes(name)
	const editable = () => owns() && !restarting() && save.state() !== 'busy'
	const on = (module) => draft.modules[module.name] ?? module.on
	const moduleOn = (name) => on(all().find((module) => module.name === name) ?? { name, on: false })
	const toggle = (module) =>
		setDraft((store) => {
			if (on(module) === module.on) store.modules[module.name] = !module.on
			else delete store.modules[module.name]
		})
	/** A module's own switch, in its row in Modules and atop its section */
	const moduleSwitch = (name) => {
		const module = () => all().find((each) => each.name === name) ?? { name, on: false }
		return html`<${Switch}
			on=${() => on(module())}
			title=${() => `${name}: ${on(module()) ? 'on' : 'off'}`}
			disabled=${() => !editable() || overridden('MODULES')}
			onToggle=${(_on) => toggle(module())}
		/>`
	}
	/** A section's first row, its module on or off; the rest of its rows show only while it's on */
	const moduleRow = (name, label, about) =>
		html`<li data-find=${name}>
			<div>
				<span>${label}</span>
				<small>${() => (overridden('MODULES') ? `${about} ${lockNote('MODULES')}` : about)}</small>
			</div>
			${moduleSwitch(name)}
		</li>`
	const modelRow = (section, label, about) => {
		const model = () => setting(section, 'model')
		const locked = () => overridden(`${section.toUpperCase()}_MODEL`)
		return html`<li data-find=${`${section}-model`}>
			<div>
				<span>${label}</span>
				<small
					>${() => (locked() ? `${about} ${lockNote(`${section.toUpperCase()}_MODEL`)}` : about)}</small
				>
			</div>
			<button
				type="button"
				class="small"
				disabled=${() => !editable() || locked()}
				title=${() => model() || 'Haiku or Luna on each thread’s runner'}
				onClick=${() => setOpen(`${section}-model`)}
			>
				${() => (model() ? shown(model()) : 'Haiku or Luna')}
			</button>
		</li>`
	}
	const numberRow = ({ find, label, about, unit, least, step, value, onValue }) =>
		html`<li data-find=${find}>
			<div>
				<span>${label}</span>
				<small>${about}</small>
			</div>
			<label class="number">
				<input
					type="number"
					class="small"
					min=${least}
					step=${step}
					aria-label=${`${label}, in ${unit}`}
					disabled=${() => !editable()}
					value=${value}
					onChange=${(event) => {
						const typed = Number(event.currentTarget.value)
						if (event.currentTarget.value !== '' && typed >= least) onValue(typed)
					}}
				/>
				<span>${unit}</span>
			</label>
		</li>`
	const directorRow = (field, label, about, unit, least) =>
		numberRow({
			find: `director-${field}`,
			label,
			about,
			unit,
			least,
			step: 1,
			value: () => setting('director', field),
			onValue: (value) => setDraft((store) => void (store.director[field] = value)),
		})
	// A pick counts at once, like a module's switch; Save and restart sends it with the rest
	const picking = () => (open() === 'director-model' ? 'director' : 'memory')
	const choose = (to) =>
		setDraft((store) => {
			store[picking()].model = to.model ? formatAgent(to) : ''
		})
	const chosen = () => agentTo(setting(picking(), 'model'))
	const save = busy(() =>
		restart({
			modules: snapshot(draft.modules),
			...(draft.invites !== undefined && { invites: draft.invites }),
			...Object.fromEntries(
				SECTIONS.map((section) => [section, changesIn(section)]).filter(
					([, changed]) => Object.keys(changed).length,
				),
			),
		}),
	)
	const restartNow = busy(() => restart())
	const picker = () =>
		html`<div class="model-for">
				<${Show}
					when=${() => open() === 'director-model'}
					fallback=${html`<p>
						Writes and merges memory’s lines. Choose a cheaper model here without changing the
						thread’s agent.
					</p>`}
				>
					<p>
						Picks who answers a group message that names no one. A small, quick model does it best.
					</p>
				<//>
			</div>
			<${ModelPicker}
				getTo=${(runner) =>
					chosen().runner === runner.name ? chosen() : { runner: runner.name, model: runner.model }}
				selectedRunner=${() => chosen().runner}
				before=${html`<li class="models" role="presentation">
					<button
						type="button"
						role="option"
						class="ghost model"
						aria-pressed=${() => String(!chosen().model)}
						onClick=${() => choose(agentTo(''))}
					>
						<span
							>${() =>
								open() === 'director-model'
									? 'Haiku or Luna, else each thread’s agent'
									: 'Each thread’s agent'}</span
						>
						<${Show} when=${() => !chosen().model}><${Icon} name="check" /><//>
					</button>
				</li>`}
				onChoose=${choose}
				onConfigure=${choose}
			/>`
	const ABOUT = {
		bots: 'Agents with a name and a home thread, called into any thread with @.',
		memory: 'One short line per message, so an agent reads the lines instead of every word.',
		director: 'Picks who answers a group message that names no one.',
	}
	const sections = [
		{
			id: 'people',
			label: 'People',
			owner: true,
			find: () => [
				{
					id: 'invites',
					label: 'Only invited people get in',
					text: 'require invites tailnet friends',
				},
				{ id: 'invite', label: 'Invite someone', text: 'copy link guest' },
				{ id: 'person-owner', label: 'Who’s in', text: 'owner you' },
				...invited().map((person) => ({
					id: `person-${person.name}`,
					label: person.name,
					text: 'invited remove',
				})),
			],
			page: () =>
				html`<${People}
					on=${invitesOn}
					owner=${() => server().settings?.owner}
					disabled=${() => !editable()}
					onToggle=${(_on) =>
						setDraft((store) => {
							if (store.invites === undefined) store.invites = !invitesOn()
							else delete store.invites
						})}
				/>`,
		},
		{
			id: 'devices',
			label: 'Devices',
			// In arbe desktop anyone may join another house from here; only the owner has a device link
			owner: !joinHouse,
			find: () =>
				[
					owns() && {
						id: 'devices',
						label: 'Your other devices',
						text: 'device link phone laptop key',
					},
					joinHouse && {
						id: 'join',
						label: 'Join another house',
						text: 'invite link switch server friend desktop',
					},
				].filter(Boolean),
			page: () => html`<${Devices} owns=${owns} />`,
		},
		{
			id: 'runners',
			label: 'Runners',
			find: () => [
				{ id: 'add-runner', label: 'Add a runner', text: 'key command machine lend connect' },
				...runners.map((runner) => ({
					id: `runner-${runner.name}`,
					label: runner.name,
					text: 'runner revoke version outdated',
				})),
			],
			page: () =>
				html`<${Runners} onPeople=${() => (owns() ? () => setOpen('people') : undefined)} />`,
		},
		{
			id: 'bots',
			label: 'Bots',
			find: () => [
				{ id: 'bots', label: 'Bots', text: ABOUT.bots },
				{
					id: 'bots-voice',
					label: 'Shared instructions',
					text: 'every bot reads voice',
				},
			],
			page: () =>
				html`<ul class="rows">
					${moduleRow('bots', 'Bots', ABOUT.bots)}
					<${Show} when=${() => moduleOn('bots')}>
						<li class="wide" data-find="bots-voice">
							<div>
								<span>Shared instructions</span>
								<small>Every bot reads these on top of its own.</small>
							</div>
							<textarea
								rows="8"
								aria-label="Shared bot instructions"
								disabled=${() => !editable()}
								value=${() => setting('bots', 'voice')}
								onInput=${(event) =>
									setDraft((store) => void (store.bots.voice = event.currentTarget.value))}
							></textarea>
						</li>
					<//>
				</ul>`,
		},
		{
			id: 'memory',
			label: 'Memory',
			find: () => [
				{ id: 'memory', label: 'Memory', text: ABOUT.memory },
				{
					id: 'memory-model',
					label: 'Writer model',
					text: 'memory model writes lines',
				},
				{
					id: 'memory-compact',
					label: 'Compacts past',
					text: 'compaction tokens threshold',
				},
			],
			page: () =>
				html`<ul class="rows">
					${moduleRow('memory', 'Memory', ABOUT.memory)}
					<${Show} when=${() => moduleOn('memory')}>
						${modelRow('memory', 'Writer model', 'Writes and merges memory’s lines.')}
						${numberRow({
							find: 'memory-compact',
							label: 'Compacts past',
							about: 'A thread longer than this gets its older turns written as lines.',
							unit: 'k tokens',
							least: 10,
							step: 10,
							value: () => Math.round(setting('memory', 'compactAt') / 1000),
							onValue: (thousands) =>
								setDraft((store) => void (store.memory.compactAt = thousands * 1000)),
						})}
					<//>
				</ul>`,
		},
		{
			id: 'memory-model',
			label: 'Memory’s model',
			parent: 'memory',
			page: picker,
		},
		{
			id: 'director',
			label: 'Director',
			find: () => [
				{ id: 'director', label: 'Director', text: ABOUT.director },
				{ id: 'director-model', label: 'Model', text: 'director picks with' },
				{
					id: 'director-context',
					label: 'Reads the last',
					text: 'director messages context',
				},
				{
					id: 'director-timeout',
					label: 'Gives up after',
					text: 'director seconds timeout',
				},
				{
					id: 'director-burst',
					label: 'Waits for more',
					text: 'director seconds burst timing',
				},
			],
			page: () =>
				html`<ul class="rows">
					${moduleRow('director', 'Director', ABOUT.director)}
					<${Show} when=${() => moduleOn('director')}>
						${modelRow('director', 'Model', 'Picks who answers. A small, quick model does it best.')}
						${directorRow('context', 'Reads the last', 'How much of the thread it weighs.', 'messages', 1)}
						${directorRow('timeout', 'Gives up after', 'Then nobody is picked.', 'seconds', 1)}
						${directorRow('burst', 'Waits for more', 'A quick run of messages is read as one.', 'seconds', 0)}
					<//>
				</ul>`,
		},
		{
			id: 'director-model',
			label: 'The director’s model',
			parent: 'director',
			page: picker,
		},
		{
			id: 'modules',
			label: 'Modules',
			find: () =>
				all().map((module) => ({
					id: `module-${module.name}`,
					label: module.name,
					text: server().about?.[module.name],
				})),
			page: () => html`
				<${Show} when=${() => overridden('MODULES')}>
					<p class="mute">${lockNote('MODULES')}</p>
				<//>
				<ul class="rows modules">
					<${For} each=${all}
						>${(module) => {
							// Parsing every module's README at once is the list's whole first-render cost; a tick
							// later costs nothing the user notices and keeps the list itself light to mount.
							const [about, setAbout] = createSignal('')
							onSettled(() =>
								queueMicrotask(() => setAbout(aboutModule(server().about?.[module.name]))),
							)
							return html`
								<li
									data-find=${() => `module-${module.name}`}
									class=${() => ({ off: !on(module), open: expanded() === module.name })}
								>
									<div
										class="about"
										onClick=${(event) => {
											// A link in the description opens itself, not the row; the name is the button for keys
											if (!event.target.closest('a')) expand(module)
										}}
									>
										<button type="button" aria-expanded=${() => String(expanded() === module.name)}>
											${() => module.name}
										</button>
										${
											// Its own template: the markdown it fills in would throw off the walk to what follows
											html`<small class="markdown" innerHTML=${about} />`
										}
									</div>
									${moduleSwitch(module.name)}
								</li>
							`
						}}<//
					>
				</ul>
			`,
		},
		{
			id: 'usage',
			label: 'Usage',
			module: 'usage',
			find: () => [{ id: 'usage', label: 'Open usage', text: 'tokens cost spend' }],
			page: () =>
				html`<ul class="rows">
					<li data-find="usage">
						<div>
							<span>Open usage</span>
							<small>Tokens and cost at list price, by day, thread and model.</small>
						</div>
						<button
							type="button"
							class="small"
							onClick=${(_event) => {
								panel.hidePopover()
								openUsage()
							}}
						>
							Open usage
						</button>
					</li>
				</ul>`,
		},
		{
			id: 'about',
			label: 'About arbe',
			find: () => [
				{ id: 'version', label: 'Version', text: 'update arbe desktop' },
				{ id: 'changes', label: 'What changed', text: 'changelog news' },
				...(owns() ? [{ id: 'restart', label: 'Restart', text: 'server' }] : []),
				{ id: 'story', label: 'Story', text: 'walkthrough' },
			],
			page: () =>
				html`<ul class="rows">
					<${VersionRows} onChanges=${(_e) => setOpen('changes')} />
					<${Show} when=${owns}>
						<li data-find="restart">
							<div>
								<span>Restart</span>
								<small
									>${() =>
										restarting() === 'stopped'
											? 'The server stopped: it can’t restart itself here. Start it again with node bin.js.'
											: 'Stops the server and starts it again. Threads pick up where they were.'}</small
								>
							</div>
							<button
								type="button"
								class="small"
								data-fuzz-skip
								disabled=${() => Boolean(restarting()) || restartNow.state() === 'busy'}
								onClick=${(_e) => restartNow()}
							>
								<${Busy} state=${() => (restarting() ? 'busy' : restartNow.state())}>Restart<//>
							</button>
						</li>
					<//>
					<li data-find="story">
						<div>
							<span>Story</span>
							<small>The walkthrough, with the live house around this chat.</small>
						</div>
						<button type="button" class="small" onClick=${(_event) => setChat(false)}>Story</button>
					</li>
				</ul>`,
		},
		{
			id: 'changes',
			label: 'What changed',
			parent: 'about',
			page: () => html`<${WhatChanged} />`,
		},
		{
			id: 'feedback',
			label: 'Send feedback',
			foot: true,
			find: () => [{ id: 'feedback', label: 'Send feedback', text: 'bug idea report' }],
			page: () => html`<${Feedback} />`,
		},
	]
	const shownSections = () =>
		sections.filter(
			(section) =>
				(!section.owner || owns()) &&
				(!section.module || server().modules.includes(section.module)),
		)
	return html`
		<${Popover}
			class="settings"
			modal=${true}
			button=${() =>
				html`<button
					class="ghost small foot-toggle settings-toggle"
					type="button"
					aria-label="Settings"
					title="Settings"
				>
					<${Icon} name="settings" />
				</button>`}
			ref=${(el) => (panel = el)}
			onToggle=${(event) => {
				if (event.newState === 'open') {
					if (owns()) loadInvites()
				} else {
					setOpen('')
					forgetLink()
				}
			}}
		>
			<${Sections}
				title="Settings"
				sections=${() => shownSections()}
				start=${() => (owns() ? 'people' : 'about')}
				open=${open}
				onOpen=${setOpen}
				onClose=${(_event) => panel.hidePopover()}
			/>
			<${Show} when=${() => changes()}>
				<footer class="unsaved" role="status">
					<span
						>${() =>
							restarting() === 'stopped'
								? 'The server stopped: start it again with node bin.js.'
								: restarting()
									? 'Restarting…'
									: `${changes()} unsaved ${changes() === 1 ? 'change' : 'changes'}`}</span
					>
					<button
						type="button"
						class="ghost small"
						disabled=${() => !editable()}
						onClick=${(_event) => discard()}
					>
						Discard
					</button>
					<button
						type="button"
						class="small save"
						data-fuzz-skip
						disabled=${() => !editable()}
						aria-busy=${() => !editable()}
						onClick=${(_event) => save()}
					>
						<${Busy} state=${() => (restarting() ? 'busy' : save.state())}>Save and restart<//>
					</button>
				</footer>
			<//>
		<//>
	`
}

/** A chosen model as a button shows it; one with no runner of its own runs on each thread's */
const shown = (text) => {
	const to = agentTo(text)
	return to.runner ? writtenTo(to) : writtenTo({ ...to, runner: '' }).slice(0, -1)
}

/** Changes not saved yet, kept if the settings close before saving: module switches, then each section's fields */
const [draft, setDraft] = createStore({
	modules: {},
	/** Invites on or off, while it differs from what the server runs */
	invites: undefined,
	memory: {},
	director: {},
	bots: {},
})
const SECTIONS = ['memory', 'director', 'bots']
/** Drops every change not saved yet */
const discard = () =>
	setDraft((store) => {
		store.modules = {}
		store.invites = undefined
		for (const section of SECTIONS) store[section] = {}
	})
/** What the server runs for a field it may leave unset */
const DEFAULTS = {
	memory: { model: '', compactAt: 100000 },
	director: {},
	bots: { voice: '' },
}
const running = (section, field) =>
	server().settings?.[section]?.[field] ?? DEFAULTS[section][field]
/** A field as it will be saved: the draft's, else the server's */
const setting = (section, field) => draft[section][field] ?? running(section, field)
/** A section's fields that differ from what the server runs */
const changesIn = (section) =>
	Object.fromEntries(
		Object.entries(draft[section]).filter(([field, value]) => value !== running(section, field)),
	)
/** How many switches and fields differ from what the server runs */
const changes = () =>
	Object.keys(draft.modules).length +
	Number(draft.invites !== undefined) +
	SECTIONS.reduce((count, section) => count + Object.keys(changesIn(section)).length, 0)

/** The list's foot's Runners, with how many are online, opening Settings on them */
export function RunnersButton() {
	const online = () => runners.filter((runner) => runner.online).length
	return html`<button
		class="ghost small foot-toggle runner-toggle"
		type="button"
		aria-label=${() => `Runners, ${online()} online`}
		title=${() => `${online()} runner${online() === 1 ? '' : 's'} online`}
		onClick=${(_event) => openRunners()}
	>
		<span>Runners</span>
		<small class="count" aria-hidden="true">${() => online()}</small>
	</button>`
}
