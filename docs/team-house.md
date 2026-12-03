# A house for a team

One machine, a house per team, each with its own runner in a Docker box and its own address on your tailnet. A team reaches its own house and nothing else of yours. Linux with Docker and Tailscale; the teams join your tailnet as members.

## Once

In the admin console's Access controls, replace any grant that gives `autogroup:member` everything with one for you, since team members are members too, and add the tag that hosts the houses:

```json
"tagOwners": { "tag:arbe": ["you@github"] },
"grants": [{ "src": ["you@github"], "dst": ["*"], "ip": ["*"] }]
```

Then start a small Tailscale node here that hosts every team's address, and open the link it prints:

```sh
docker run -d --name arbe-houses --restart unless-stopped --network host -v arbe-houses-tailscale:/var/lib/tailscale \
  --entrypoint tailscaled tailscale/tailscale --statedir=/var/lib/tailscale --socket=/var/lib/tailscale/tailscaled.sock --tun=userspace-networking
docker exec arbe-houses tailscale --socket=/var/lib/tailscale/tailscaled.sock up --hostname=arbe-houses --advertise-tags=tag:arbe --timeout=30m
```

## Per team

In Access controls, add the team, its grant and its Service's approval:

```json
"groups": { "group:acme": ["alice@github"] },
"grants": [{ "src": ["group:acme"], "dst": ["svc:acme"], "ip": ["tcp:443"] }],
"autoApprovers": { "services": { "svc:acme": ["tag:arbe"] } }
```

Under Services, add `acme` on port 443. Then here, with the Serve port `house create` prints:

```sh
arbe house create acme
echo '{ "address": "https://acme.<tailnet>.ts.net" }' > ~/.local/share/arbe/houses/acme/arbe.json
arbe start --house acme -d --no-runner
docker exec arbe-houses tailscale --socket=/var/lib/tailscale/tailscaled.sock serve --service=svc:acme --https=443 http://127.0.0.1:3101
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

1. Invite her to your tailnet (Users → Invite), and once she's joined, add her login to `group:acme`. Now she reaches the house's address, and nothing else.
2. `arbe invite alice --house acme`, and send her the message it prints. Its link is hers alone; opened on a device on your tailnet, it lets her in.

`arbe invites --house acme` lists who holds one; `arbe uninvite alice --house acme` takes hers back at once.

## What the team can and can't reach

Their agents work in the folder you named and can change anything in it, git hooks included. They spend the login you signed the box in with. They reach the internet, and services on this machine that listen on every address. They can't reach your home, your keys, your other houses, or any house as its owner. [Sharing a runner in a Docker box](sandboxes.md) has the details.
