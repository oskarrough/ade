# arbe

arbe is a multi-user-durable-group-chat-schedulable-malleable-coding-agent-ide-program for working with friends and AI.

It's my main interface for working with coding agents because I can use all my subscriptions, I can schedule tasks and I can let agents run on any machine I want via runners. Oh, and we can steer coding agents together via personal invite links.

You chat and steer coding agents together. Bots can coordinate your threads and set up recurring tasks on a schedule.

There is no hosted cloud, and no accounts. You own the server and everything is stored in a single, local sqlite file. You share your machine on your private Tailscale so friends can reach it, then send a personal invite link so they can get in. Whoever gets in can use every runner in your house, so read [SECURITY.md](SECURITY.md) first.

- Everything is durable i.e. it survives crashes and restarts.
- Agents naturally message each other across threads, bots coordinate work efficiently.
- Provider-agnostic via `pi`, including your Claude, ChatGPT or Antigravity subscriptions.
- Most features are modules that you can turn on and off.

## Install

I recommend the desktop apps:

- [Linux arbe.tar.gz](https://github.com/oskarrough/arbe2/releases/latest/download/arbe-desktop-linux.tar.gz)
- [macOS arbe.dmg](https://github.com/oskarrough/arbe2/releases/latest/download/arbe-desktop-mac.dmg)
- [Windows arbe.exe](https://github.com/oskarrough/arbe2/releases/latest/download/arbe-desktop-windows.exe)

Or one-liner for Linux and macOS:

```shell
curl -fsSL https://github.com/oskarrough/arbe2/releases/latest/download/install.sh | sh
```

Or run it via npx:

```bash
npx --allow-git=all 'github:oskarrough/arbe2#semver:*'
```

> Note, arbe requires that you have [pi](https://www.npmjs.com/package/@earendil-works/pi-coding-agent) logged in to a model provider (`npm i -g @earendil-works/pi-coding-agent`, `pi`, `/login`). The apps aren't signed yet, so Windows and macOS [warn the first time](desktop/README.md#unsigned-for-now).

## More

- [Running the server](docs/server.md): other machines, friends, settings, where your data lives
- [Modules](docs/modules.md): bots, scheduled tasks, search and the rest
- [The API and CLI](docs/api.md)
- [Security](SECURITY.md): who gets in and what they can do
