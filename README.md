# arbe

arbe is a multiplayer group chat with AI agents program, where you run and own the server.

You get bots, multi-user durable threads, and scheduled tasks. Agents naturally message each other across threads, if you want, and bots coordinate work efficiently. Bring any model `pi` can use, your Claude, ChatGPT or Antigravity subscription included.

You get "runners" aka a way to let agents work in the environments you want.

You can let friends in if you like. Anyone on your tailnet comes in under their Tailscale login. Or turn on "Only invited people get in" in Settings → People and send each friend a link with their own secret key; that works for tailnet friends too. Whoever gets in can use every runner in your house, so read [SECURITY.md](SECURITY.md) first.

## Install

The desktop app: [Linux](https://github.com/oskarrough/arbe2/releases/latest/download/arbe-desktop-linux.tar.gz) (or `curl -fsSL https://github.com/oskarrough/arbe2/releases/latest/download/install.sh | sh`), [macOS](https://github.com/oskarrough/arbe2/releases/latest/download/arbe-desktop-mac.dmg), [Windows](https://github.com/oskarrough/arbe2/releases/latest/download/arbe-desktop-windows.exe). On Windows the app alone joins someone else's server; to run your own you need WSL, where the app starts it for you. The apps aren't signed yet, so Windows and macOS warn the first time; [here's how past it](desktop/README.md#unsigned-for-now).

In a browser: run `npx --allow-git=all github:oskarrough/arbe2#semver:*` and open the address it prints. It starts the server and lends it this machine, so agents can work right away. You need Node 24 or newer and [pi](https://www.npmjs.com/package/@earendil-works/pi-coding-agent) logged in to a model provider (`npm i -g @earendil-works/pi-coding-agent`, `pi`, `/login`).

Arbe updates itself: the desktop app checks every hour and npx on each start, and when a newer release is ready you press Update in the sidebar.

## More

- [Running the server](docs/server.md): other machines, friends, settings, where your data lives
- [Modules](docs/modules.md): bots, scheduled tasks, search and the rest
- [The API and CLI](docs/api.md)
- [Security](SECURITY.md): who gets in and what they can do
