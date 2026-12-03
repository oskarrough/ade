# A house for a team

One machine, a house per team, each with its own runner in a Docker box and its own small machine on your tailnet, shared with that team alone. Teammates stay on their own tailnets; they reach their house and nothing else of yours. Linux with Docker and Tailscale.

## Once

In the admin console's Access controls, add the tag the houses' machines wear, and let people you share one with reach it over HTTPS:

```json
"tagOwners": { "tag:arbe": ["you@github"] },
"grants": [{ "src": ["autogroup:shared"], "dst": ["tag:arbe"], "ip": ["tcp:443"] }]
```

## Per team

```sh
arbe house create acme
echo '{ "address": "https://acme.<tailnet>.ts.net" }' > ~/.local/share/arbe/houses/acme/arbe.json
arbe start --house acme -d --no-runner
```

Then its machine, a Tailscale node in a container, named after the house. Open the link `up` prints, and point it at the Serve port `house create` printed:

```sh
docker run -d --name arbe-acme --restart unless-stopped --network host -v arbe-acme-tailscale:/var/lib/tailscale \
  --entrypoint tailscaled tailscale/tailscale --statedir=/var/lib/tailscale --socket=/var/lib/tailscale/tailscaled.sock --tun=userspace-networking --port=0
docker exec arbe-acme tailscale --socket=/var/lib/tailscale/tailscaled.sock up --hostname=acme --advertise-tags=tag:arbe --timeout=30m
docker exec arbe-acme tailscale --socket=/var/lib/tailscale/tailscaled.sock serve --bg --https=443 http://127.0.0.1:3101
```

The runner, in the folder the team works in:

```sh
cd ~/code/acme-app
arbe runner --house acme --docker --name acme-box --dir . --login
```

Sign in to a model in the box's shell. For the team to push, give it a fine-grained GitHub token for just that repo, with Contents read and write:

```sh
gh auth login --with-token   # paste the token, Enter, Ctrl+D
gh auth setup-git
```

Then `exit`, and run the same line without `--login`. `arbe link --house acme` brings you in.

## Bringing someone in

1. In Machines, share `acme` with her. She accepts it in her own tailnet, without leaving it. If she's also a member of yours, suspend her there first, or the share lands in your tailnet and she can't reach the house.
2. `arbe invite alice --house acme`, and send her the message it prints. Its link is hers alone.

`arbe invites --house acme` lists who holds one. To take someone out, unshare the machine and `arbe uninvite alice --house acme`.

## What the team can and can't reach

Their agents work in the folder you named and can change anything in it, git hooks included. They spend the login you signed the box in with. They reach the internet, and services on this machine that listen on every address. They can't reach your home, your keys, your other houses, or any house as its owner. [Sharing a runner in a Docker box](sandboxes.md) has the details.
