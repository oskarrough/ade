# Message addresses

Every message already has a number, its id, and ids are counted across the whole house: no two threads share one. What's missing is a way to hand that number to someone and have it open the message, whatever they're in. Today an agent can read a thread's tail or search it, `arbe read` reads after an id but not the id itself, and a recap's `[#12](#message-12)` counts messages from the thread's first, so it means nothing in another thread.

## The address

```
141238/141700      thread 141238, message 141700
141700             the same message, in the thread that wrote it
http://…/?thread=141238&message=141700   the same, as a link
```

`thread/message` is the one arbe writes, so a reader sees where it points. It reads like `12/ada`, a bot in thread 12, which `post` already takes. Rex does the same with its blocks: anything that takes a session also takes a block's full id and uses "the session that holds the block". Here a message names its thread, so the id alone is enough to find it; the thread is there for people, and for forks.

A fork shows its parent's messages from before it forked, under their own ids. So `141238/141700` can open the message in a fork of the thread that wrote it, while `141700` alone opens it where it was written. A thread that doesn't show the message is an error that names the one that does: `Thread 141238 has no message 141700; thread 140002 does`. As Rex's resolver does, a miss never guesses.

Only messages have addresses. An id that's another kind of entry, a director's pick or a delivery, says so. A message its author took back opens as `(taken back by oskar)`, as memory has it.

## Where it works

- `threads`: a new `message` takes any of the three forms and gives that message whole, with its author, its thread and whom it asked, paged by `at` like `zoom`'s when it's long. The tool's own lines already start `#141700`; its description says that number is an address.
- `zoom`: stays your own memory's `id+n`. Those are positions in your memory, not messages, and two numbers in one tool would invite mixing them.
- `arbe read 141238/141700`, `arbe read 141700` or `arbe read <link>`: that message whole. `arbe read 141238` stays the newest 50.
- The page: `?thread=141238&message=141700` opens the thread scrolled to that message and lights it for a moment, as a search result does today, from anywhere, the phone and a fresh load included. A message's menu gets Copy link. A link to a message inside a message opens the same way, and Cmd- or Ctrl-click puts it beside.
- The composer: a pasted link stays a link. The agent reads it as text and passes it to `threads`; nothing is expanded or turned into a chip.
- Recap: the model still writes positions, which it reads from memory, and the module turns each into the message's address before anyone sees it, so the recap's page and its tool both give `[#141700](?thread=141238&message=141700)`. A recap read from another thread then opens the right message.

## Not doing

- No bare `141700` in a message turns into a link: numbers turn up everywhere.
- No reading around a message yet (`--before`, `--around`). `threads({thread, query})` and `arbe read --after` cover most of it; add it when a worker clearly needs it.
- No titles in addresses. Titles change; Rex's own advice is to keep the id in anything that has to keep working.
