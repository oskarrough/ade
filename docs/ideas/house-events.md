# House events

Rex emits an event "whenever something changes: a window opens, a terminal changes directory, a program exits, a session is destroyed", and anything can listen: a Lua handler, or `rex events --json`, one line per event ([Events](https://www.superlogical.com/rex/docs/reference/events)). Scope is a flag: one session, or `--all`.

An event here is the same: something that happened in the house, which anything can react to, a scheduled task, its script, a script on the feed, or a terminal running `arbe events`.

arbe already writes most of them down. Every thread's trail is a list of steps, each with a kind and its facts, about 35 kinds (`stepText` in lib/util.js). Meanwhile three things invent their own words for waiting on something:

- `schedule`'s `when` waits for `{online: "vps"}`, `{offline: "vps"}`, `{failed: 12}` or `{answered: 12}`, four keys with their own wording, validation and matching code.
- `hooks` brings in a GitHub `push`, a failed `ci` run, or any `hook` POST, each to one task.
- A scheduled task's script polls, and posts to its agent only when something changed.

## One short list

An event is `{kind, thread, at, entry?, …its facts}`, read from what the trail writes today: `{kind, thread, at, entry?, …its facts}`. It starts with seven, documented in the API doc from the same place `stepText` reads:

- `failed` and `answered`: a run in the thread failed, an agent there answered
- `created` and `archived`
- `asked` and `question-answered`: an agent left a question for a person, a person answered one. The trail writes the answer today; `asked` is a new step
- `online` and `offline`: a runner, `{kind, runner, at}`, not in any thread's trail

The trail's other kinds stay narrative for its tab. A kind joins the list when something real wants it, since every kind on it is a contract that stored tasks and scripts depend on.

Outside events stay outside. A GitHub push or a webhook POST carries text from someone outside the house and a secret per task, so it goes to the task that asked for it, as now.

## One way to wait

`when` takes a kind, and where:

```
schedule({when: {event: "failed", under: 12}, script: "…", count: 50, instructions: "…"})   # any thread under mine
schedule({when: {event: "archived", thread: 12}, instructions: "…"})                         # this one thread
schedule({when: {event: "online", runner: "vps"}, instructions: "…"})
```

`thread` is one thread, `under` a thread and everything below it, which is what a lead watches. Leaving both out means the whole house, and is allowed only with a script, so it costs no model turn until the script finds something. As now, a task runs once; `count` or `until` keep it listening, the fields a repeating task already has. A script gets the event as `input.event` and decides whether the agent hears about it. A runner already in the state asked runs it at once, as today.

A task never runs on its own runs: steps its run caused, traced from its `fired` step to the messages that run held, don't match. Without that, waiting for `answered` across the house runs on its own answer, forever.

An unknown kind is refused, with the list. Rex never checks names because a script may meet an older or newer server; here the tool and the house are always the same version, and a typo that waits forever is the worse failure.

`after: 12`, which runs once thread 12 has no work left, stays as it is: it waits for a state, not an event.

## One stream

`arbe events` prints each event as it happens, one line each, like the trail tab's; `--json` gives one object per line, `--thread 12` one thread, `--under 12` a thread and everything below it. It is a feed view on the socket, `events` with the same scopes, so the page, a script and the CLI hear the same thing, and a reconnect with `after` misses nothing. It shows what everyone in a house can already read in every thread's trail, no more.

## What goes

- `when`'s four keys and their own wording, validation and matcher. Stored tasks are converted once at startup, meaning for meaning: `{failed: 12}` becomes `{event: "failed", thread: 12}`. `after` isn't touched.
- The schedule module's special case that watches the trail for `failed` and `answered` only; one matcher reads the list.

`hooks`'s `on` stays: it names an outside source. Scripts stay as they are and gain `input.event`.

## Not doing

- Handlers in the house. A task with a script is the handler.
- Message text in events.

## Open question: is the thread the log?

A thread holds its messages, and beside them its trail, a second list of what happened. Oskar's picture is that a thread is the log. Events would come from what the trail writes today, whichever way that goes; whether the trail stays a list of its own or becomes part of the thread is its own decision, not this one.

## For later

Two small lessons from Rex's config, worth taking when we next touch settings: an unknown setting in `arbe.json` is a warning, not an error, and `rex config check` shows what a config would change before it's loaded, which `arbe config check` could copy.

And [custom actions](https://www.superlogical.com/rex/docs/customize/actions): a named action with typed arguments that a key, the command palette and the CLI all run. For arbe that would be a named prompt with typed arguments, run from the composer, `arbe do` or a scheduled task.
