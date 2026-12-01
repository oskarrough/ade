# Lend a runner without lending your machine

An agent on a runner can do anything that runner's OS user can, and everyone in your house can use every runner ([SECURITY.md](../SECURITY.md)). To share a runner but not your files, run it in a Docker box. Add `--docker` to the line Runners gives you:

```sh
curl -fsSL https://<machine>.ts.net/connect-runner | ARBE_KEY=air_… sh -s -- --name box --dir ~/code/project --docker
```

or, with arbe installed, `arbe runner --docker --server https://<machine>.ts.net --name box --dir ~/code/project`. After it first connects, `arbe runner --name box` is enough.

The box sees only the folders you name, at the same paths, and has a home of its own. Agents in it find no `~/.ssh`, no other projects and no Windows drives. It has git, gh, node, pi, Claude Code, Codex and agy. Your pi extensions come along; your logins don't.

## Its first start

The first start builds the image, which takes a few minutes. Then the box stops and asks for a model login. Add `--login` to the same line, and you get a shell in the box: sign in to Claude Code with `claude`, to Codex with `codex login --device-auth`, to Antigravity with `agy`, then connect pi to them with `pi` and `/login`. Any of them can be skipped; one login is enough. To push, also run `gh auth login` with a fine-grained token scoped to just that repo, `gh auth setup-git`, and `git config --global user.name` and `user.email`. Type `exit` and start the box again without `--login`. The login stays in a Docker volume, `arbe-runner-box`, so it survives restarts. `docker volume rm arbe-runner-box` throws it away.

Whoever uses the box spends that login. A subscription works, but it's yours they're spending; an API key with a spending cap puts a ceiling on it. Likewise, whoever uses the box pushes as its GitHub login.

## What it needs

- Docker running on the box's machine. Docker Desktop works, and so does plain Docker on Linux.
- The house's tailnet address, not `localhost`. The box comes in over the network with its runner key, like any other machine. On the house's machine, `localhost` would make it the owner, so `--docker` refuses it.
- The house started with `arbe --no-runner`, if it shares a machine you're protecting. Then the house lends no runner there.

Ctrl+C stops the box and removes its container. The volume, with its logins, stays.

## What it doesn't keep out

The box can reach the internet, your LAN and your tailnet. Its agents can read the runner key inside it. That key opens nothing in the house, but someone holding it could connect as `box` and knock the real one off; `arbe key box` gives it a fresh one.

The folders you name are writable from the box, so code an agent plants there, a git hook, an `.envrc`, a package script, runs as you the next time you use the folder. `--docker` refuses your home folder, and any folder holding arbe's own, where the owner key lives.

On Docker Desktop, `host.docker.internal` and its neighbours in 192.168.65.0/24, among them a proxy at `http.docker.internal:3128`, reach your machine's localhost, where the house would take a request for its owner's. The box blocks that whole range with a firewall that the runner and its agents can't take down. [runner/box.js](../runner/box.js) holds the whole recipe.

If you build a box of your own, never give it `--privileged` or the Docker socket (`/var/run/docker.sock`). Either one hands it your machine.

## Other ways

| Option                                                                      | Keeps out                                         | Still open                                                                                                               |
| --------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `--docker`                                                                  | your files, your logins, your machine's localhost | the internet, your LAN and tailnet                                                                                       |
| A VPS                                                                       | everything you don't put there                    | whatever you put there                                                                                                   |
| `--read-only`                                                               | writes and commands                               | reading: agents still read any file, `~/.ssh` included                                                                   |
| A separate OS user                                                          | your home folder                                  | localhost, so the house takes it for you ([known gaps](../SECURITY.md#known-gaps)); under WSL, `/mnt/c` and `/mnt/d` too |
| A locked-down WSL distro (`automount` and `interop` off in `/etc/wsl.conf`) | Windows drives and programs                       | localhost, with WSL's mirrored networking                                                                                |

Only `--docker` has been tried, on Docker Desktop under WSL.
