# A house for a team

One machine, a house per team, each with its own runner in a Docker box. A team sees its own house and the folder you give its runner, nothing else of yours. Linux with Docker and Tailscale.

```sh
arbe house create acme
arbe start --house acme -d --no-runner
tailscale serve --bg --https=3101 3101
```

`house create` prints the ports; use its Serve port, the second one, in the `tailscale serve` line.

The runner, in the folder the team works in:

```sh
cd ~/code/acme-app
arbe runner --house acme --docker --name acme-box --dir . --login
```

Sign in to a model in the box's shell, exit, and run the same line without `--login`.

Then bring people in:

```sh
arbe invite alice --house acme
```

Send her the message it prints. `arbe link --house acme` brings you in.

## What the team can and can't reach

Their agents work in the folder you named and can change anything in it, git hooks included. They spend the login you signed the box in with. They reach the internet, and services on this machine that listen on every address. They can't reach your home, your keys, your other houses, or any house as its owner. [Sharing a runner in a Docker box](sandboxes.md) has the details.
