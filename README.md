# surge-conf

Surge profiles for macOS and iOS plus a matching Clash/mihomo profile, all
generated from templates so no credential is ever committed. The dler-io rule
sets are vendored for Surge; Clash fetches most remotely but inlines the
`AI_Suite.list` snapshot so DNS protection does not depend on a download.
The per-vendor AI lists (`Rules/Anthropic.list`, `OpenAI.list`, `Gemini.list`)
the Google lists (`Google.list`, `Google_Shared.list`), `Meta.list`, and
`Crypto.list` are maintained here instead and inlined into the Clash profile.
`Rules/GeolocationCN.list` is a snapshot of v2fly `geosite:cn`, matched to
`Domestic` ahead of the dler-io list. Clash embeds it so a LAN subscription
doesn't need a separate `Rules/` directory.

## Layout

```
*.base.ini / *.base.yaml / *.base.conf   tracked    templates, no secrets
conf-gen.json                            gitignored your providers
.conf/                                   gitignored rendered profiles
Rules/                                   tracked    64 vendored rule sets, 7 maintained here
scripts/                                 tracked    gen, link, sync, macOS firewall
wiki/clash.md                            notes on the Clash ecosystem
web-ui/                                  local editor for conf-gen.json
```

Templates hold structure only. They do not know your providers' names,
protocol, parameters, URLs, or how many there are — those come from
`conf-gen.json` and are expanded by loops at render time.

## Quick start

```sh
cp conf-gen.example.json conf-gen.json   # then fill in your own providers

pnpm gen --all        # yarn gen --all         | npm run gen -- --all
pnpm link:surge       # yarn link:surge        | npm run link:surge
pnpm sync             # yarn sync              | npm run sync
```

`conf-gen.example.json` documents every option, required and optional.

### Edit configuration in a browser

Run `npm ci --prefix web-ui` once to install the editor's own dependencies.
Then run `npm run web-ui` and open <http://127.0.0.1:4173>. Edit your VPS
nodes, subscription feeds, and profile settings, then select **Save configuration**
to update the gitignored `conf-gen.json`. Use **Advanced options** to edit proxy
parameters and engine overrides, or open **Profile settings** to edit shared host
pins, template variables, and the home exit. **Advanced JSON** remains available
for direct file editing. If you're starting a new file, see the `vars` section of
`conf-gen.example.json` for the template variables to set in **Profile settings**.
Each overwrite saves the previous file to `.backups/` first. Backups are
private and gitignored; they contain the same credentials as `conf-gen.json`.
There is no previous version to back up on the first save.

For local development, run `npm run web-ui:api` in one terminal and
`npm run web-ui:dev` in another, then open <http://127.0.0.1:5174>. The Vite app
proxies the local API and does not depend on the separate `web/` app. See
[`web-ui/README.md`](web-ui/README.md) for the feature and routing layout.

The **Language** menu follows your browser by default and offers English,
Simplified Chinese, and Traditional Chinese. An explicit choice is remembered
in this browser and does not change the configuration file.

After saving, select **Generate profiles** and choose Surge Mac, Surge iOS,
and/or Clash. **Sync to iCloud** is off by default. When selected, it publishes
only the selected Surge profiles plus their shared configuration and rules to
Surge’s iCloud Drive folder. An unselected Surge profile already in iCloud is
kept; Clash is not synced to iCloud. The editor doesn’t deploy to servers.

### Import Clash over the LAN

`npm run web-ui` also starts the read-only Clash profile server on port `8890`.
On another device, import `http://<this-computer-LAN-IP>:8890/Clash.yaml` using
the address in the editor header or one of the URLs printed at startup.
Generate the Clash profile first; the server picks up regenerated files without
restarting. The editor and its API stay on `127.0.0.1:4173`.

All Clash builds (`--clash`, `--all`, and the legacy `--clash-tun` alias)
serve the same `Clash.yaml` with `tun.enable: true` and IP-based DoH bootstrap.
Native Mihomo needs permission to create a tunnel. Clash Meta for Android
uses its own VPN service. On macOS and Windows, [Clash Verge Rev 2.6.0](https://github.com/clash-verge-rev/clash-verge-rev/blob/v2.6.0/crates/clash-verge-config-render/src/tun.rs)
overrides `tun.enable` with the app's saved TUN switch. Authorize the service
and enable TUN once per installation, not on every import. A subscription
cannot grant OS permissions or force Verge's switch on.

The Clash URL serves credentials over unencrypted HTTP. Use it only on a
trusted network; do not port-forward it. The listener defaults to all IPv4
interfaces, with access limited to local/private addresses. Set `CLASH_HOST`
to bind to a specific interface address or `CLASH_PORT` to change the port.
If you already run `npm run serve:clash` separately, stop it before starting
the editor on the same Clash port.

Group icons come from the matching `icon-url` in `Shared.base.ini`. Subscription
and home groups use their configured icons in both clients. The clients still
need to reach the image hosts to display them.

If a Clash subscription shows `COMPATIBLE`, check its provider's node count and
last fetch error before changing the group filter. When a direct download fails,
set `subscriptions[].downloadVia` in `conf-gen.json` to a working static proxy
that can connect without the feed. Avoid a group that needs that same feed to
start. This changes only the Clash subscription download, not the selected exit.

For remote rule lists, set the separate top-level `clashRuleDownloadVia` in
`conf-gen.json` to a static proxy name. This defaults to `DIRECT` and applies
only to HTTP rule providers, not inline rules, local files or user traffic.

Clash subscription health checks and `Auto - UrlTest` use HTTPS by default.
An explicit `subscriptions[].testUrl` overrides the provider's test URL.

### DNS in Clash

Set `clashDnsVia` in `conf-gen.json` to a static Clash VPS name to send
ordinary Cloudflare and Google DoH requests through that node. It defaults to
`DIRECT`. Both DoH URLs use IP addresses, so they need no DNS bootstrap.
This setting is independent of rule downloads and the selected `Proxy` group.

Mihomo returns a fake IPv4 address locally and recovers the hostname when
an app connects. For TCP through a domain-capable exit such as Snell or
VLESS, the exit resolves that hostname. If Mihomo needs a real DNS answer
for an `Anthropic`, `OpenAI`, `Gemini` or `AI_Suite` domain, `rcode://refused`
refuses it locally instead of querying an upstream server. This can break
UDP or other features that require real addresses. Clash rejects UDP/443 for
those four rule sets so QUIC clients can retry over TCP. Other UDP traffic,
including NTP, keeps its existing routing. AliDNS over HTTPS resolves
proxy endpoints and `DIRECT` destinations. `direct-nameserver-follow-policy`
keeps the AI refusals in effect for direct lookups. This policy does not
cover an app's own DoH, names outside the lists or traffic outside the VPN.

## Commands

Any package manager works, but they differ on passing flags. **yarn and pnpm
forward them as written; npm needs a `--` separator first:**

```sh
pnpm gen --all
yarn gen --all
npm run gen -- --all
```

With npm the separator is not optional, and forgetting it fails in two
different ways. A flag npm does not recognise makes it print its own usage and
stop, which is obvious. A flag npm *does* recognise — `--all` is one of its own
options — gets swallowed silently: `npm run gen --all` exits 0 having rendered
only the Surge profiles, with no `Clash.yaml` and no warning.

The table lists the script and its flags; prefix them as above.

| script | what it does |
| --- | --- |
| `gen` | render the Surge profiles into `.conf/` |
| `gen --clash` / `gen --all` | render Clash instead / both |
| `gen --out <dir>` | render somewhere else |
| `gen --standalone` | copy `Rules/` into the output instead of symlinking it |
| `gen:check` | verify the templates carry no secrets, render nothing |
| `link:surge [dir]` | symlink the rendered directory into Surge's profiles |
| `sync` / `sync:dry` | publish the iOS profile to iCloud Drive |
| `sync --with-macos` | publish the macOS profile alongside it |

Every script takes `--help`.

### Crypto routing

Surge and Clash use the same `Rules/Crypto.list` for exchanges, wallets, and
other listed crypto services. The **Crypto** group includes Bybit’s main,
regional, API, and testnet domains. It defaults to Direct; select another exit
in your client without changing **Finance**, which still handles PayPal.

### Surge 6.13 and later

`Proxy` defaults to `Auto - Smart` for new selections. Surge remembers existing
choices; to opt in, run `surge-cli policy-group set Proxy 'Auto - Smart'`.
This does not change the manual AI or Relay groups. Connectivity probes use
HTTPS. Set logging on each device in Diagnostic Settings, not via `loglevel`.

## Optional kill switch (macOS)

[`scripts/setup-fail-close.sh`](scripts/setup-fail-close.sh) supports Surge
Enhanced Mode (default) or [Clash/Mihomo TUN](#clashmihomo-tun). Both require
the stock `com.apple/*` PF anchor. Run it locally or
from the **same trusted LAN**, not over Tailscale or a remote VPN. Entering
locked mode clears PF's system-wide connection states and can interrupt other
connections. Start with the read-only check:

```sh
scripts/setup-fail-close.sh check  # no sudo needed
yarn setup:fail-close install --confirm  # or: npm run setup:fail-close -- install --confirm
```

`install --confirm` installs the boot daemon as soon as the guard and PF rules
are active. For a reversible trial, run `yarn setup:fail-close install` without
`--confirm`. Test a new LAN connection, DNS blocking with the tunnel off, and recovery
with it on. Run `yarn setup:fail-close install --confirm` within 180 seconds to
keep that trial without restarting it. Otherwise the guard removes itself.

The `setup:fail-close` command runs the firewall script with `sudo`, not the package manager.
If multiple adapters are active, append `--interface en0` (substitute your
Wi-Fi or Ethernet device) to both `check` and `install`. `rules` previews the
locked policy. The daemon remembers the adapter, not an SSID: it follows the
adapter's current private IPv4 subnet, even on a different Wi-Fi network.

When the selected engine's process, tunnel or routes can't be verified, the guard blocks
Internet and VPN traffic and outbound TCP/UDP ports 53 and 853 on every
interface. Localhost, the selected LAN, DHCP, Bonjour and link-local Apple
Continuity traffic remain available. This isn't DNS content inspection: HTTPS
to a LAN resolver remains possible. With the tunnel healthy, only direct DNS on the
selected adapter is blocked. The Mac template enables Surge's VIF Lockdown
(`vif-lockdown = true`, incompatible with `compatibility-mode = 5`). Its reject
routes complement PF during transitions, but are released at logout or reboot.
PF polls once a second and starts via launchd; early boot is not covered
until the guard starts.

```sh
npm run setup:fail-close -- status
npm run setup:fail-close -- remove  # unload and uninstall
```

### Clash/Mihomo TUN

Use the [shared Clash profile](#import-clash-over-the-lan). Only one engine
can be guarded at a time. If switching, use the local console to remove the
old guard and stop its tunnel before starting another. Let the client finish
its first startup and download rules **before** installing the new guard.
Verify that TUN is actually routing traffic, not just enabled in the YAML:

```sh
scripts/setup-fail-close.sh check --engine clash  # expect clash: online (utunN)
yarn setup:fail-close install --engine clash     # start the 180-second trial
# Test LAN access, DNS and Internet with TUN off, then restore TUN and confirm.
yarn setup:fail-close install --engine clash --confirm
```

The guard checks that two public IPv4 routes use the same `utun` and that a
recognized core (e.g. `verge-mihomo` or `mihomo`) owns its kernel socket.
A GUI process, system proxy, or unrelated VPN is not enough. No controller
secret is required. The check detects tunnel ownership, **not** whether a
particular proxy node works. Clients that delegate TUN to an unrecognized
helper cannot start a new Clash trial. `strict-route` alone is not a kill switch.

## How rendering works

`conf-gen.json` declares `vps[]` and `subscriptions[]`. A node is a name, a
type, a server, a port and an open bag of parameters, so any protocol both
engines support works. Templates loop over whatever is declared:

```ini
{{#vps}}
{{surge}}                       → Name = snell, host, port, psk=…, …
{{/vps}}
{{#subscriptions}}
{{surgeGroup}}                  → Name = select, policy-path=…, prefix=…
{{/subscriptions}}
Proxy = select, …, {{vps.names}}, {{subscriptions.include}}
```

Exit VPSes chain through `Relay` (`underlying-proxy` in Surge, `dialer-proxy`
in Clash) unless they set `relay: false`. `Direct` skips the relay hop.
To add dedicated first hops alongside the subscription nodes in `Relay`, set
`"relayOnly": true` on each desired `vps` entry in `conf-gen.json`. These nodes
dial directly and are not offered as exits in Proxy, AI, or other routing
groups. Set `"engines": ["surge"]` for a Surge-only relay such as Snell v6.
For an `aiOnly` VPS, use `"extraGroups": ["Google", "Streaming"]` in Advanced JSON
or `conf-gen.json` to offer it as an exit in selected groups without changing
any defaults. Supported extras are Google, Meta, Streaming, Apple, Finance,
Crypto, and Others. Proxy already offers AI exits.

Adding a third VPS or a second subscription is an edit to `conf-gen.json`;
neither the templates nor the generator change.

### Home exit through a hop (`macminitw`)

An optional `macminitw` section in `conf-gen.json` describes a server at home
that listens only on a tailnet address. The client can't dial it, so every
node is chained (`underlying-proxy` / `dialer-proxy`) through a select group of
your VPSes, which reach it over their own Tailscale. It renders:

```ini
Home Snell = snell, 100.x.y.z, 6160, psk=…, underlying-proxy="Via Home"
Via Home   = select, "My VPS 1", "My VPS 2"        # pick the hop
Home Exit  = select, "Home Snell", "Home SS", "Tailnet"   # pick the exit
[Tailscale personal]                               # optional, Surge only
```

`Home Exit` is also offered in `Proxy`; nothing routes to it by rule. These
nodes stay out of `vps[]` because those are exits of their own and already
chain through `Relay`. Clash gets only nodes whose `engines` include `clash` (mihomo
has no Snell v6). Without the section, every token renders empty. Field
reference: `conf-gen.example.json`.

Mihomo joins the tailnet itself, as a `tailscale` proxy named `Tailnet`.
`100.64.0.0/10` and `*.ts.net` go to `Tailnet Peers`, which defaults to that
proxy, and `*.ts.net` is resolved with mihomo's `ts://Tailnet` DNS. The
control-plane names stay `DIRECT`, or the node waits on its own login. A
reusable auth key is shared with the iPhone: Clash registers its own node and
keeps it in `state-dir`. Set `authKey.clash` only to use a different key. Set
`exitNode.clash` only when this phone should also exit
through that node. Without it, `Tailnet` reaches peers and is not offered as
an internet exit.

`macminitw.tailscale.dnsServer` accepts a shared list or per-platform lists.
Surge 6.13 uses the device network for resolvers not covered by a peer, subnet
route or selected exit. For a Mac with an exit and an iPhone without one, use
`{"macos": ["1.1.1.1", "8.8.8.8"]}` to avoid explicitly sending iOS tailnet
queries to public resolvers. An omitted platform inherits tailnet DNS; review
its global nameservers too. Without an upstream resolver, hostname lookups
through an exit can fail with "No available upstream DNS server" even when
bare IPs work. For peer-only access, use MagicDNS, pinned names or IPs.

Set `tailscale.autoAddMagicDnsRule` per platform, e.g. `{ "ios": true,
"macos": false }`, to reach tailnet devices from the iPhone (Surge is its only
Tailscale client there) while the Mac leaves them to the Tailscale app. The
exit node only carries Internet traffic, so both work at once.

Tailnet names are not in public DNS, and on the iPhone neither
`autoAddMagicDnsRule` nor a public resolver in `[Host]` got Safari an answer.
What works: pin each name the iPhone needs in `vars.HOST_PINS`
(`"<name> = <100.x>"`, rendered into `[Host]`; it holds addresses, so it lives
in `conf-gen.json`, not a template). `exitNode` also takes a value per platform
(`{ "ios": "none" }`): with the exit node offline, the policy stopped reaching
tailnet peers at all.

Tailnet peers (`100.64.0.0/10`, `*.ts.net`) go to the `Tailnet Peers` group,
chosen per device: keep `Direct` on a Mac running the Tailscale app, and pick
`Tailnet` on the iPhone, where the system has no route to `100.x` and DIRECT
silently goes nowhere.

Clash uses the same `vars.HOST_PINS` list (`"<name> = <ip>"` lines). Each name
becomes a `hosts:` entry, stays out of fake-ip, and is routed ahead of other
rules: `DIRECT` for a LAN address, `Tailnet Peers` for a tailnet address when
Tailscale is configured. Surge macOS still uses `/etc/hosts`.

If `vars.HOST_PINS` is absent, the generator combines legacy `IOS_HOST_PINS`
and `CLASH_HOST_PINS`, keeping unique entries and reporting conflicting addresses
for the same hostname. The web editor saves the combined list as `vars.HOST_PINS`.

Interactive sign-in is stored per device and starts from Surge's policy
editor, which can't open `Tailnet` because it comes from `Shared.ini`. Give the
iPhone an auth key instead: `"authKey": { "ios": "tskey-auth-…" }`.

`Rules/` is symlinked into the output rather than copied, because `RULE-SET`
paths are relative to the profile. That keeps one copy on disk and always
current, but it ties the output to this repo. `--standalone` copies instead,
producing a directory that works on its own — use it to hand the config to
someone else, or to keep the generated profiles after deleting the repo:

```sh
pnpm gen --all --standalone --out ~/surge-config
```

### Why the repo is publishable

`pnpm gen` refuses to run if a template contains something that looks like a
real value — a `psk`, a password, a bare IP address, a `policy-path` that is
not a placeholder. The check runs against the **templates**, not the output, so
a provider added to a template but never declared in `conf-gen.json` fails the
build rather than leaking.

## Findings

Things that cost time to work out, most of them undocumented.

### Paths and includes

**`#!include` resolves against the profile's own directory.** Symlinking just
`Surge-Macos.conf` into `Profiles/` fails with *"Failed to load detached
section from: Shared.ini"* — Surge looks for it next to the profile. Symlink
the whole directory instead, so the profile, `Shared.ini` and `Rules/` stay
together. That is what `pnpm link:surge` does, and the same rule is why
`pnpm gen` puts a `Rules` symlink beside the rendered profiles: `RULE-SET`
paths are relative to the profile too, so `Rules/` has to sit in the output
directory rather than at the repo root.

**Surge iOS resolves only one directory level for local `RULE-SET` paths.**
`Rules/AdBlock.list` loads; `Rules/Media/ABC.list` reports *"The file does not
exist"* for all 44 nested lists while every top-level list resolves fine. Surge
Mac handles both depths. This is not in the manual — it was found by loading
the profile on a device and reading External Resources.

Rather than flatten the repo, `scripts/sync-icloud.sh` stages a copy and
rewrites `Rules/<group>/X.list` → `Rules/<group>_X.list`, along with the
references inside the profiles. The source tree keeps its structure for Mac.

**Profiles may live in a subdirectory** — *"Supports choosing profiles in a
subdirectory"* (Surge iOS 4.0.2). That only ever covered locating a profile,
which is why it says nothing about the rule-set path behavior above.

**iCloud Drive can't carry a symlink to the repo.** It doesn't follow symlinks
the way Dropbox does, and more fundamentally a symlink stores a path —
`/Users/…` means nothing on iOS. The real bytes have to live in the synced
folder, hence the publish step.

**`.<profile>.conf.iosinterface`** files hold per-profile UI state next to the
profile. The sync excludes dotfiles, which also protects them from `--delete`;
wiping them loses your policy selections.

### Policies

**`underlying-proxy` is a `[Proxy]` policy parameter, not a policy-group one.**
Its *value* may name a group, which is easy to misread as meaning it can be
declared on a group. Chains are built by defining a proxy policy that carries
the parameter:

```ini
My VPS 1 = snell, …, underlying-proxy=Relay
Relay = select, Direct, include-other-group="Subscription"
```

**`external-policy-name-prefix` renames, it does not filter.** Two groups
pointing at one `policy-path` with different prefixes contain the same nodes
under different labels — and download the feed twice. Use
`policy-regex-filter` to actually narrow a subscription, or
`include-other-group="…"` to reuse an already-loaded group's nodes.

**A `select` group defaults to its first member**, but a manual selection is
persisted per-profile and wins over the config afterward. Reordering a group
you have already touched on a device changes nothing until you re-select.

**`url-test` over a single policy group** tests that group as one unit rather
than latency-testing the nodes inside it. `include-other-group` expands them
into real candidates.

### Rules

**`FINAL` is required** — *"The FINAL rule must be written after all other
rules."* Without it, unmatched traffic falls through to DIRECT. Note that
`FINAL,Others,…` is only as useful as `Others`' first member.

**`skip-proxy` does not skip rule matching.** It *"forces connection to these
domain/IP ranges to be handled by Surge VIF instead of Surge proxy"* — in
Enhanced Mode those connections still hit `[Rule]`. LAN traffic needs explicit
rules, which is why `[Rule]` opens with the builtins:

```ini
RULE-SET,SYSTEM,DIRECT
RULE-SET,LAN,DIRECT
```

**Some vendored rules can't fire.** The lists carry 42 `URL-REGEX` rules, which
only match HTTPS when MITM is enabled for the host (there is no `[MITM]`
section here), and 20 `PROCESS-NAME` rules, which are macOS-only.

### QUIC

**Proxy policies block QUIC by default** — *"If this parameter is omitted,
proxy policies block QUIC by default."* The log line *"QUIC traffic detected,
blocked based on policy settings"* is this default, not a rule in this repo;
`block-quic` is set nowhere. The client falls back to HTTPS/TCP, and the
following *"[UDP] Closed for inactivity"* is just the abandoned session timing
out. `DIRECT` does not block QUIC, so seeing this means the request was
proxied. Override with `block-quic=off` on a policy, or
`external-policy-modifier="block-quic=off"` for a whole subscription.

## Known issues

- **`conf-gen.json` is the only irreplaceable file here.** It is gitignored, so
  it is not on GitHub, and nothing else holds your PSKs, subscription URLs or
  secrets. Losing the working copy means recovering them from your providers by
  hand. Back it up somewhere encrypted before deleting or moving the repo.
- **Edits made in Surge's UI are lost on the next render.** Surge rewrites the
  profile when you change a policy, but the profile is generated and
  gitignored, so `pnpm gen` overwrites it. Change the template or
  `conf-gen.json`, not the rendered file.
- **The `[General]` templates disable the LAN restrictions**
  (`proxy-restricted-to-lan`, `gateway-restricted-to-lan`) while listening on
  `0.0.0.0`, and expose `external-controller-access` on every interface. That
  is an unauthenticated proxy plus a remote-control API for anyone who can
  reach the machine. Tighten these before using the profile on a network you
  do not trust.
- **Vendored rule sets are pinned** to whatever upstream served when they were
  downloaded; nothing refreshes them. The Clash profile does not share this
  problem — it fetches the same lists as `rule-providers`.

## Sources

- [Profile / detached sections](https://manual.nssurge.com/overview/configuration.html)
- [Common policy parameters](https://manual.nssurge.com/policy/parameters.html)
- [Policy including](https://manual.nssurge.com/policy-group/policy-including.html)
- [FINAL rule](https://manual.nssurge.com/rule/final.html)
- [Ruleset](https://manual.nssurge.com/rule/ruleset.html)
- [Misc options](https://manual.nssurge.com/others/misc-options.html)
- [Surge iOS release notes](https://kb.nssurge.com/surge-knowledge-base/release-notes/surge-ios)
