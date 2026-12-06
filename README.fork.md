# What this fork adds

This is a fork of
[magpie-community/plugins](https://github.com/magpie-community/plugins). The
packages themselves, how to write one, and how publishing works are described
in upstream's [README.md](README.md) and in each package's own `README.md` —
this fork leaves all of them exactly as upstream wrote them, so that a merge
from upstream never has to merge past a fork edit. What this fork adds on top
of them is written down here, in a file of its own.

Package versions are upstream's three numbers, plus one of this fork's: a fork
release is `<upstream version>-fork.<n>`, so `0.2.36-fork.1` is the first fork
release of the version upstream published as `0.2.36`, and `0.2.36-fork.2` is
that same release with one more fork change on it. `n` counts fork releases
only; it starts at 1 and goes up by one each time. When upstream publishes a
new version, the base — upstream's three numbers — moves, and `n` starts again
at 1 (`0.2.37-fork.1`), which semver already orders after every
`0.2.36-fork.*`.

The suffix earns its keep: semver has no fourth number, and the three-number
form a fork reused would read to magpie as an older version than the upstream
release it is based on. `-fork.<n>` is a pre-release, so `0.2.36-fork.1` sorts
*before* `0.2.36` — right, because upstream's release is the one without this
fork's changes — and before `0.2.37`, so upstream moving on is still seen as an
update. For the same reason this fork does not use build metadata
(`0.2.36+1`): semver compares `0.2.36+1` and `0.2.36+2` as equal, so the second
fork release would look like the first.

A consequence to know: a version with a suffix is a *pinned* spec to magpie
(`Pinned`), so a fork release never auto-updates — the Plugins page notes a
newer version and the reader installs it. That suits a fork, whose numbers
upstream has never published.

The base is the version upstream had when the fork change went in, not
whatever `packages/*/package.json` said last: this fork merges upstream's
releases and re-reads them, and a merge that brings upstream's own version
bump in must be followed by moving the base up (and `n` back to 1).

The package's entry points are upstream's, not this fork's: `main` is
`./opencode.mjs` (a five-line re-export of the named plugin, for OpenCode 1.x)
and `exports["."]` is `./opencode2.mjs` (the `{id, setup}` default, for
OpenCode 2.x, carried byte for byte from `scripts/opencode2.mjs` and checked as
such by `scripts/check.mjs`). A fork release keeps both in `files` beside the
modules it adds; `index.mjs` stays where it was and is what the two re-export,
so neither a fork edit nor an upstream release has to touch the other.

## One switch per card, and what each of them turns on

All five of this fork's plugins put their difference from upstream behind
magpie switches (`auth.options`), off by default: off sends what upstream sends,
on sends what the vendor's own client sends. `codearts` and `officeace` are two
providers of one package with a card each, so they carry a switch each. They
are drawn in the provider's editor under the models — Provider › Edit › **Plugin options** — and
magpie reads them as the plugin works, so a flip reaches the next request and
nothing restarts.

| Plugin | Switch | On means |
|---|---|---|
| `workbuddy` | `request_format_2108` — *Send as CodeBuddy CLI 2.108.1* | chats go out in the CLI's shape |
| `raccoon` | `request_shape_desktop_1_1_5` — *Send as the Raccoon desktop app 1.1.5* | chats go out in the app's shape |
| `loomy` | `request_shape_client_0_9_39` — *Send as the Loomy client 0.9.39* | chats go out in the client's shape |
| `codearts` | `request_shape_ide_0_2_9` — *Send as the CodeArts IDE 0.2.9 agent* | chats go out in the IDE agent kernel's shape, and the check-in names the desktop client's channel |
| `officeace` | `request_shape_officeace_1_8_1` — *Sign the daily claim the way OfficeAce 1.8.1 does* | the claim stops signing `x-subscription-type`; a refused catalog is remembered rather than re-asked |
| `trae` | `request_shape_client_0_1_69` — *Send as the TRAE SOLO CN client 0.1.69* | chats go out in the client's shape |

The switches cover the *request's shape* and nothing else: headers, the body's
transform, the stream's framing. What each plugin reads off the vendor — the
credit windows, the model lists, the check-in, the sign-in's renewal — is not
behind a switch, because turning that off would make the plugin lie about the
account instead of sending a different client.

There is one deliberate exception, and it is about a misreading rather than a
read: `officeace`'s switch also decides what a *refused* model catalog means.
Upstream calls it a dead sign-in; the client's own reading is that the derived
MaaS pair went stale. Both are conclusions about an answer that already came
back, so putting the choice behind the switch is not hiding a fact — the
section below says exactly what moves. The sections below say for each plugin
where the line is.

One thing in `codearts`' chats is **not** behind the switch, because it is not a
choice of shape: the `user-agent`. Huaweicloud's WAF refuses `magpie/<version>`
with `403 TM.00000001` 网络繁忙, so every chat carries the agent kernel's own
(`ai-sdk/provider-utils/4.0.21 runtime/bun/1.4.4`) whether the switch is on or
off — upstream learned this in 0.3.32 and this fork has it from the merge. The
same merge stopped that `403`, and every other `403`, from reading as a lost
sign-in; the section on `codearts` says which ones still do.

**In OpenCode** there are no switches, so each plugin reads its shape from
what OpenCode does have: `raccoon` and `loomy` keep the vendor client's shape
there — the same thing their switch asks for, so a missing `input.magpie` is
read as "on" rather than "off" (`shapeOf` in each `extras.mjs`), while
`workbuddy` goes by its install tuple's `requestFormat` value and sends
magpie's own shape when that says nothing (`formatOf` in its `index.mjs`).

A switch declares no `default: true`, so a fresh install sends upstream's
request until someone turns it on. magpie caps an option's label at 60
characters and its description at 300 (`host.js`'s `shown`), silently
truncating anything longer; the two plugins that declare a switch assert in
their tests that all four languages fit.

## `workbuddy`: the CodeBuddy CLI 2.108.1 request shape

A chat to the China build can go out in the shape of the official CodeBuddy
CLI, `@tencent-ai/codebuddy-code` 2.108.1, instead of WorkBuddy's own desktop
app.

**In magpie** it is a switch (`auth.options`), drawn with the plugin's other
switches in the provider's editor — WorkBuddy › Edit › **Plugin options**, under
the models:

| Switch | On means |
|---|---|
| `request_format_2108` — *Send as CodeBuddy CLI 2.108.1* | chats go out in the CLI's shape |
| off | chats go out in WorkBuddy's desktop app's shape |

A switch takes effect on the next request (magpie keeps it, then reads it as it
works); nothing restarts. The AI build declares no such switch: it has the one
format.

**In OpenCode** there are no switches, so the format comes from the plugin
tuple's second entry:

```json
["@magpie-community/opencode-workbuddy-auth", { "requestFormat": "codebuddy-2108" }]
```

A switch wins over the tuple (a host with switches is one whose user set them
and can't see the tuple), and with no switch on the tuple's value stands.
`"magpie"`, the default, is the format every request used before the option
existed, and a value naming neither is read as `"magpie"`, so a typo sends what
every request sent before rather than failing a chat.

A third format is one more boolean switch beside this one, and the newest one on
sends: magpie hands a plugin nothing when a switch changes, so no switch can
tell whether another was turned on after it, and the plugin fixes the order
instead of letting the last one clicked win.

What changes — a 2.108.1 chat is nine headers and no more, which is what
DurinDoor v3.18.0's own `codebuddy-cn` executor puts on the wire (and that
request is the one checked against the gateway in production):

- `User-Agent: CLI/2.108.1 CodeBuddy/2.108.1`, `X-IDE-Type: CLI`,
  `X-IDE-Name: CLI` — the CLI's own naming of itself in place of the app's
  (`buildUserAgent()`, `CliClientInfoProvider`);
- the three it keeps from before: `X-Product: SaaS`, `x-codebuddy-request: 1`,
  `x-requested-with: XMLHttpRequest`;
- `Accept: text/event-stream`, because a chat there is always streamed;
- everything the app adds goes — `X-User-Id`, `X-Domain`, `X-API-Key`, the
  enterprise pair, `X-IDE-Version`, `X-Agent-Intent`, `X-Agent-Purpose`,
  `X-Private-Data`, `X-Agent-Type`, `X-Agent-Runtime`, and the whole
  `X-Stainless-*` set;
- magpie's own hint headers (`X-Magpie-Session`, `X-Magpie-Agent`) go too:
  they are the host's, meant for the plugin, and a request naming this host is
  not the 2.108.1 request this format copies. The session they carry is read
  off before they are taken off, so nothing the plugin does with it is lost;
- the four conversation ids go too: DurinDoor's request carries none, and it
  is the one checked against the gateway;
- the body is not gzipped: no CLI capture carries a `Content-Encoding`;
- the body is always streamed (`stream: true`), because the gateway answers
  `11101 Non-stream chat request is currently not supported` to one that
  isn't. A client that asked for the whole reply at once still gets it: the
  chunks are put back together into one `chat.completion`;
- `stream_options: {"include_usage": true}` is added when the client named
  none, and left as it wrote it when it did;
- `reasoning_effort: "none"`/`"off"` is deleted, not sent — the gateway has no
  such effort — and any other effort gains `reasoning_summary: "auto"` beside
  it, overwriting a caller's own. `verbosity` is never written. A chat that
  spells its effort `reasoning: {effort}` gains nothing, as there;
- `max_tokens`/`max_completion_tokens` follow the model: gpt-5.x and
  o1/o3/o4 take `max_completion_tokens`, everything else `max_tokens`, and an
  explicitly set destination field wins.

What does not change: the bearer token, the body's `model`, `messages`,
`tools` and sampling fields, and everything the plugin sends that isn't a
chat — the product config, the meter and the daily check-in are not chats, and
`/v1/messages` and count_tokens are another API whose headers no CodeBuddy
capture describes. WorkBuddy AI has the one format — the option is about the
China build's chat endpoint.

Where the fingerprint comes from: DurinDoor v3.18.0's
`open-sse/{registry,executors}/codebuddy-cn.js`, run and captured — the
request it actually sends, not a reading of the bundle. 2.108.1 is the release
it mirrors, and the reason to mirror that one rather than a later release is
that from 2.146.0 the CLI mints UUIDv7 conversation ids, whose first 48 bits
are a real creation timestamp, and later releases add headers and body fields
(`baggage` in 2.164.0, `cache_retention` and `extra_vars` in 2.172.1) that a
2.108.1-shaped request should not carry. `packages/workbuddy/format.test.mjs`
pins the plugin against that capture. The shape itself — the nine headers, the
body transform, the stream reassembly — is `packages/workbuddy/codebuddy.mjs`,
a file of its own so that following upstream's `index.mjs` never has to merge
past it.

## `raccoon`: the desktop app's request shape, on a switch

Everything this fork does to a chat on its way out — the desktop app's
headers, thinking in its own per-family shape, the `max_tokens` floor,
`stream_options` — rides on one magpie switch, off by default.

**In magpie** it is a switch (`auth.options`), drawn with the plugin's other
switches in the provider's editor — Raccoon › Edit › **Plugin options**, under
the models:

| Switch | On means |
|---|---|
| `request_shape_desktop_1_1_5` — *Send as the Raccoon desktop app 1.1.5* | chats go out in the app's shape |
| off | chats go out in upstream's shape |

A switch takes effect on the next request (magpie keeps it, then reads it as
it works); nothing restarts.

**In OpenCode** there are no switches, so the request keeps the app's shape —
the same thing the switch asks for. That is why "no `input.magpie`" is not
"off": `shapeOf` in `packages/raccoon/extras.mjs` reads it that way.

What the switch does **not** carry: the vision whitelist and the picker
fallbacks, the `refresh_conflict` heal, the phone-side grant and the check-in
triage. Those are readings of what the vendor says rather than shapes of the
request, and turning them off would make the plugin lie about the account
rather than send a different client.

`RACCOON_USER_AGENT` still overrides the SDK's own UA the switch puts on; set
it to an empty string to leave magpie's own alone.

The one thing it does not change is the version it reports of itself:
`packages/raccoon/package.json` is upstream's number with this fork's suffix
(above) — `0.1.13-fork.3` as this is written — and the package is not renamed,
so what a vendor sees is still upstream's own name.

## `raccoon`: what the app's request shape is

The User-Agent was the first half of a larger difference. All of what follows
is what the switch above turns on. The desktop app's
chat calls are not made by its JavaScript: the Electron build writes the config
out and a bundled CPython sidecar (`resources/box-agent-runtime/`) makes the
call with the `openai` 2.8.0 SDK over httpx. So the request is defined by
Python code inside a PyInstaller archive, and the plugin had been guessing at
it.

What the app sends that the plugin did not, now in
`packages/raccoon/vendor-wire.mjs`:

- **`X-Stainless-*`**, six headers, one of which nobody guesses right: the
  SDK's `platform_headers()` names `Windows`/`MacOS`/`Linux`, `CPython`,
  `3.12.13` (the interpreter the app bundles) — and for arch, `other:amd64` on
  a Windows x64 build, because `get_architecture()` maps `arm64`/`aarch64`,
  `arm` and `x86_64` and nothing else, while `platform.machine()` on Windows
  says `AMD64`. macOS and Linux name themselves normally.
- **`x-client-*`**, five headers, from the `ClientInfo` the app hands its
  sidecar over ACP: `@raccoon/office-desktop`, `official`, the app version as
  `v1.1.5`, the OS version, and `desktop-windows-x64` — a second spelling of
  the same machine, different from the SDK's next door. No device id is sent,
  because the app has none. A version that is not exactly three numbers costs
  that one header and nothing else; a non-ASCII name falls back to `raccoon`;
  and none of the five goes to any host but `xiaohuanxiong.com`
  (`RACCOON_CLIENT_HEADERS_HOSTS` adds hosts, for a relay).
- **`X-RACCOON-Session-ID`/`-Turn-ID`/`-Title`/`-Call-Kind`**, the turn
  headers. The plugin sees no session, so the session id is derived from the
  conversation's first message — the same one on every turn of it, which is
  what the app's own id does. `Call-Kind` is left off: the app's value comes
  from its ACP caller, `box_agent` itself contains no `chat` literal, so
  inventing one would be a guess — and an absent header is what the app sends
  when its caller passes nothing.
- **`X-Org-Code`**, from the auth record's `office_identity`: a team seat sends
  it, a personal one sends nothing, which is why its absence is the usual case.
- **`Accept-Encoding: gzip, deflate`**, httpx's own default, which Node's fetch
  would otherwise replace with `br`/`zstd`.
- **thinking, per model family.** This was the one real bug: the plugin wrote
  `extra_body.thinking.type` for every model. Only deepseek and doubao read
  that. qwen reads `enable_thinking`; kimi-k3 and the glm-5.3 pair take
  `reasoning_effort` and treat *off* as `low`, not `none`; gemini and gpt-6
  have models that must never be told "off" (`gemini-2.5-pro`,
  `gemini-3.1-pro`); a gpt-6 given function tools is told `none` regardless;
  and sensenova defaults to `none` except one measured model that defaults to
  `low`. The plugin only sees what the agent asked for, so a body with no
  thinking intent is left alone rather than given one.
- **`stream_options: {include_usage: true}`** on every stream.

Where these come from: not a reading of the app, but the app's own bytecode,
executed. `helper/raccoon-vendor-fixture.mjs` unpacks the asar and the
PyInstaller archive, and `helper/raccoon-vendor-fixture.py` runs
`platform_headers`, `ClientInfo.headers_for_url`, `_agent_headers` and
`_apply_thinking_params` out of it and prints what they return.
`packages/raccoon/testdata/vendor-desktop-1.1.5.json` is that output, and
`vendor-parity.test.mjs` pins the module against it. Regenerating needs
CPython 3.12 and the app's zip, neither of which CI has, so the JSON is
committed and `--check` is a local tool.

What cannot be matched, and is listed as such in `KNOWN_DIVERGENCES`: `host`
and `content-length` differ because a relay is not the app and the body is not
byte-identical. `Connection: keep-alive` is set the way httpx sets it; whether
a transport forwards a forbidden header is the transport's business (Bun does,
Node's undici does not), so it is not listed as a divergence.

## `raccoon`: a renewal answers for its own account, and a check-in reads back

Two readings of the vendor's answers, neither of them a shape of the request,
so neither is behind the switch above.

**A renewal is taken only if it answers for the seat's own account.** The
desktop app signs in to one account at a time and rotates its own refresh
token, so a token that moved can answer for someone else; taking it billed the
seat to that account and showed its credits (upstream #166). `callRefreshApi`
now carries the uid the seat was signed in with (`expectedUid`) and refuses a
different one — the stored credential is left exactly as it is, the seat is not
marked expired (`signIn: "kept"`), and a later attempt can still answer its own
account. The `200822` heal takes the same care: it adopts the app's token only
when both sides name the same uid, and it passes the seat's uid on when it has
to spend the refresh.

**A check-in reads the credits list again after claiming.** The list is
written behind the grant and lags a minute or three, so a read taken
immediately after the claim called a paid day unpaid. The claim now re-reads,
falls back to the vendor's own grant flags in `setting_info` when the list is
still behind, and counts a day once — a flag still present on the next call is
not counted twice. Concurrent check-ins for one account share a single run
(`checkinInFlight`).

## `raccoon`: a busy vendor is not a dead sign-in

A seat's access token here lives **thirty days** — the `expires` written at
sign-in is the token's own `exp`, and the vendor issues it for a month. Against
a token that long, `refreshLead` was five minutes: one window a month, and no
second try if the vendor happened to be busy in it.

It was, and the answer was taken as a verdict. `callRefreshApi` treated **any**
4xx as `signIn: "expired"`, and the vendor's concurrency limiter answers
`429 {"code":200103,"message":"limiter_request_error","details":"request
exceed max time, retry after:0s"}` — a "ask again in a second". magpie reads
`expired` as the credential's own answer and acts on it three ways at once:
it writes `Lapsed` into `logins.json`, it sets `unrenewed.gone` so `renewal()`
returns null for that token forever, and `pluginSignInsKept` skips a lapsed
sign-in. A few seconds of load therefore cost a seat the remaining weeks of its
token, with a manual sign-in as the only way back.

- `429` no longer marks the seat. Every other 4xx still does: the vendor's own
  `400 {"code":100002,"message":"params_invalid_error"}` is a dead refresh
  token and stays `expired`. `makeRefreshOnce` in `extras.mjs` had the same
  line and gets the same rule.
- `LEAD_MS` is a **day**, the most `host.js`'s `leadOf` allows. It is not
  caution: the second log showed the refresh token dies with the access token
  (all three 401s landed within a minute of their own `expires`), so the lead
  *is* the whole renewal window. A container restarted an hour before three
  seats expired, the limiter held the door for seven minutes, and all three
  died at the counter — they had already passed the windows a thirty-minute
  lead would have opened. A day costs nothing on a month-long token and holds
  a few thousand of the host's 30s retries.
- That log also showed the host asking again on its own `RENEW_RETRY` timer
  whatever the vendor said, so the vendor's `retry after:44s` was beaten after
  30. `retryAfterMs` reads it out of `details`, `renewToken` remembers it per
  refresh token (`notBefore`), and an ask before it is due throws without
  opening a socket. The wait is a wait and not a verdict: the seat is not
  marked, and a 429 still carries no `signIn`.
- A request's 401 retry no longer calls every failure `expired` either. It
  reported `expired` whenever the retry exited through its `catch`, which
  includes the limiter holding the renewal — the same conflation, one layer
  down, and the same thirty-day cost.
- The vendor's conflict answer names neither `200822` nor `refresh_conflict`
  in the text the plugin reads — it reads `details`, which says "refresh token
  conflict or reused". `callRefreshApi` now carries `err.code`, and `isConflict`
  reads it, so the heal matches the answer the vendor actually sends.
- The heal also runs **inside `renewToken`**, not only in the host's
  `auth.refresh` hook. A request that gets a 401 renews through `currentAuth`
  and never reaches that hook, so a `200822` there was swallowed by the
  retry's bare `catch` and the seat was marked expired while the desktop app
  held a live token.

Still on the host side, and not fixable here: a renewal that marked a seat
`expired` leaves `unrenewed.gone` set for that token even when a later
`changeAuth` refuses the write because a newer sign-in landed meanwhile.

## `raccoon`: the day's points run out before the permanent ones

The vendor keeps two kinds of points apart. `/api/web/points/v1/balance`
answers `daily_points` and `reward_points` beside the total: the first is the
day's grant (300 a check-in), worth nothing after Beijing midnight, and the
second — with the monthly and top-up buckets — never lapses. The bills say the
same thing from the other side: a `daily_grant` carries an `expire_at` of that
day's 23:59:59+08:00, a `reward_grant` carries none.

The plugin reported one `Credits` window over the total, so magpie saw a single
number and could not put an account with a day left behind one without: the
permanent points an account already holds would keep it in front while the
grant nobody spent expired at midnight. It now reports the two apart, each at
its own time.

- **`每日积分`** carries the day. With an unexpired `daily_grant` to say what
  the day was worth, it is a share (`used`, 0–100) plus its count, renewing at
  Beijing midnight (`resetsAt`) and `span: 86400`. Without one — unreadable
  bills, or the day before its first check-in — it is the balance alone: a
  made-up limit would always read as full. A spent day with nothing to say of
  it is `used: 100`, which is a known, used-up account where an empty window
  list would be an unknown one.
- **Both readings carry `balance`**, so the card says the same thing either
  way. magpie's `quotaText` reads a balance before it reads a share
  (`app.js`: `if (w.balance != null) return t("{n} left", ...)`), so an account
  whose bills came back and one whose did not both say "剩余 519 积分" instead of
  one showing `519 / 600 · 剩余 100%` and the other a bare total. A balance of
  0 is left out: `Allowance.Left` takes the least balance in the unit, and a
  window saying 0 while its day is merely spent would drag the account's
  `Left` to nothing beside the wallet.
- **Both name when the day ends**, `resetsAt` and `span` and `runsOutAt` —
  and that is a routing fix, not decoration. A window that names neither a
  reset nor a span leaves `Seat.Soon` at its zero value, and Smart files a seat
  whose renewal is unknown *behind every seat that told one* (`strategies.go`:
  `case x.IsZero() || y.IsZero(): return y.IsZero()`, "not known: after those
  known") — for good, so the account is never picked while any other in the
  pool has credit left. `resetsAt`/`span` alone are not enough either: the day
  lapses at 23:59:59+08 (where a `daily_grant`'s `expire_at` points), one
  second before the midnight it resets at, and `Allowance.Renewal` folds a
  lapse that comes before the reset into it — so `runsOutAt` is what ties with
  an account whose bills *were* read. A window quoting no bill names
  `nextBeijingMidnight() - 1000` itself.
- **`每日积分` never steps aside**, because its share is the only reading
  magpie can order an account by — an aside window never reaches
  `allowanceOf`, and a day set aside would leave the account with no share at
  all, which `usage` ranks *ahead* of a day nearly gone. The mark that ends the
  day's priority is its last point, not magpie's own 98%: two points still pay,
  so the account holding them still goes ahead of one whose day is gone.
- **`永久积分`** is the wallet, the rest of `available_points` after the day's
  bucket rather than the named buckets summed — a bucket the vendor adds later
  is permanent by default instead of vanishing. It is `aside: true` while
  anything of the day is left, and joins without the day's window stepping
  aside once the day is gone.

What that makes the pool do is the point. A window set aside never reaches
`allowanceOf` (`routing.go`: `if w.Aside || w.Text { continue }`), so while any
day in the pool is left, only the days are weighed and the wallets cannot drag
an account forward; the pool spends the days first. Once a day is gone its
share stays at 100, which files the account in the used-up tier
(`tier`, `routes/strategies.go`) — behind every account whose day still has
something in it, whatever its wallet holds — and `Allowance.For` takes the max
share while `Allowance.Left` takes the min balance, each window on its own, so
under `usage` the balance breaks the tie inside that tier. Stepping the day
aside instead would read as an account with no share at all, which `usage`
ranks *ahead* of a day nearly gone — the wrong end. An empty wallet is no
window at all: magpie reads a lone `balance: 0` as used up, which would bench
an account its day still pays for.

The vendor's own buckets are read as the split's source, so `daily_points`
absent is the old reading: one `Credits` share over every unexpired grant,
else the balance as a wallet. That keeps a vendor reply without the buckets —
or a relay that strips them — from having its split guessed at.

**How the balance and the bills are read is upstream's since 0.1.11**, taken
whole except for the split on top of it (`queryUsage`, `packages/raccoon/index.mjs`):

- **The balance may answer 403** (plugins#520). It does so to the vendor's own
  web page too, and until upstream 0.1.7 this plugin read the failure as no
  balance at all — `Math.floor(Number(points?.available_points) || 0)` is a
  number whatever came back, so a 403 read the account as zero credit and
  routing skipped it. The same number is now read from
  `/api/web/office/v3/setting_info`, the call the clients make on opening. A
  readable balance is not asked twice.
- **The bills are asked for as income** (`?type=income`, plugins#223): the
  endpoint caps a page at 100 rows and ignores `paging.offset`, so on a busy
  account the newest rows are all spends and the grants a window is built from
  fall out of view. A vendor that refuses the filter keeps the old paged read.
- **A grant past its `expire_at` that the balance still holds is counted back**
  (plugins#936): lapsed grants are walked newest-first until they cover the
  balance.
- **A balance a little over every listed grant keeps the window**
  (plugins#1030): within a tenth over, the total becomes the highest balance
  seen for that account and set of grants (in memory, `topBalance`), and what
  was spent is what it has gone down by since.
- **`entitlement_info` answers 403 too**, so an unread plan is left unsaid
  rather than read as Free.

Tested with `bun test packages/raccoon` (150 tests, 568 assertions, across four
files: the day's share and the permanent wallet from the vendor's own buckets,
the wallet aside while the day pays and weighing once it does not, an empty
wallet making no window, the old single-window reading for a reply without
`daily_points`, and the four readings above) and `bun scripts/check.mjs`
(every package ✓).

## `loomy`: password sign-in, and the session it keeps alive

Loomy hands out no refresh token: a session lives 14 days and only signing in
again extends it. So the account's password is the only renewal credential
there is, and this fork adds a sign-in method that takes it, plus the renewal
that keeps a password account running unattended.

The sign-in is `账号密码登录（Password sign-in）`, beside the SMS one and the
pasted session. Phone number and password go in as prompts; `node:crypto`
seals the password to the public key `getPuKey` hands out (RSA PKCS#1 v1.5, no
dependency added) and `byPwd` answers a session. `rcode` is that call's nonce,
not a captcha, which is what makes the chain unattended — and therefore
renewable. Two things the upstream does that a strict decoder rejects are both
handled: the base64 `pukey` arrives without padding, and it may be an SPKI
`SubjectPublicKeyInfo` or a bare PKCS#1 `RSAPublicKey`.

The credentials are kept in the sign-in record's `refresh` field as
`{"loginid","password"}` — that is the field magpie reads as an oauth
account's secret (`host.js` `secretOf`), and where this repo already carries
multi-part credentials (`zcode`'s `refresh: JSON.stringify(state)`, `mimo`'s
the same). They land in `plugin-auth.json`, mode 600, **plaintext: not an
encrypted vault** — the same trust model as a browser's saved passwords. SMS
sign-ins and pasted sessions carry no password and behave exactly as before.

Renewal runs on both paths, because the hosts differ:

- magpie calls `auth.refresh` with `auth.refreshLead` set, so it renews once
  per account 3 days before the end (`loomy2api`'s `session_renew_before_days`
  default is the same 3). Failures throw rather than return undefined: the
  host records its `RENEW_RETRY` cooldown only when this throws, and
  `undefined` would have it retry the same doomed call on every hook until
  the session expired on its own.
- OpenCode never calls `auth.refresh`, so the loader's `fetch` renews itself:
  a 401/403 signs in again and the request goes once more, answered with
  `X-Magpie-Sign-In: renewed`. `usage` and `checkin` are wrapped the same way.

A vendor refusal and a transport failure are kept apart. HTTP 200 with a
business code that is not `000000` is the vendor saying no on purpose — that
marks the sign-in lapsed (`signIn: "expired"`, or `X-Magpie-Sign-In: expired`).
A network error or a 5xx is no verdict on the password and leaves the account
as it was (`kept`). A renewal already made in this process is reused unless
the caller is holding that very session, which was just refused.

All of it is `packages/loomy/renew.mjs`, which `index.mjs` reaches in four
places — an import, a `loomyRenewal()` call, `return extendLoomy(renewal.extend({`,
and the closing `}))` — so that following upstream's `index.mjs` never has to
merge past the new code: `extend()` mounts `refreshLead`/`refresh` and wraps
`loader`/`usage`/`checkin` itself, so an upstream rewrite of those hooks is
wrapped rather than lost. The shape of the file split follows
`packages/workbuddy/codebuddy.mjs`.

The second fork-only file is `packages/loomy/extras.mjs`: Loomy's client tells
its own gateway that the eight onboarding tasks are done and is paid for
saying so, and this fork sends the same eight `POST
/api/v1/onboarding/tasks/complete` calls (one body field, `{"key": …}`, 10000
points in all) inside the first check-in after sign-in — serially, in the
client's order, once per account. Which keys an account has already been paid
for is kept in `$XDG_CONFIG_HOME/magpie/loomy-onboarding.json` (or
`LOOMY_ONBOARDING_LEDGER`), keyed by account id, mode 600; `LOOMY_ONBOARDING=0`
turns the whole thing off, and a check-in whose own answer was anything but a
claim pays nothing. The same file adds the `traceparent` and `loomy-version`
pair, on the chat request.

`package.json`'s `files` gains `renew.mjs` and `extras.mjs`, since an install
that left either out would have a plugin that cannot import.

### The request headers are the client's — a third fork-only file

`packages/loomy/headers.mjs` rebuilds what Loomy's own 0.9.39 client puts on
the wire. That is not decoration: the plugin reaches the same gateway the
desktop app does, and a request that identifies itself differently is
distinguishable from the app's.

**In magpie** all of it is one switch (`auth.options`), off by default, drawn
in the provider's editor — Loomy › Edit › **Plugin options**, under the models:

| Switch | On means |
|---|---|
| `request_shape_client_0_9_39` — *Send as the Loomy client 0.9.39* | chats go out in the client's shape |
| off | chats go out in upstream's shape |

A switch takes effect on the next request; nothing restarts. **In OpenCode**
there are no switches, so the request keeps the client's shape — the same
thing the switch asks for, which is why "no `input.magpie`" is not "off"
(`shapeOf` in `packages/loomy/extras.mjs`).

What the switch does not carry: the password sign-in and its renewal
(`renew.mjs`), and the onboarding ledger. Those are the account's life rather
than the request's shape.

The evidence is the client's own traffic. The app ships an LLM debug proxy
(`electron/llm/llm-debug-proxy.js`, switched on by `LOOMY_LLM_DEBUG_PROXY=1`)
that records every completion verbatim; those recordings are in
`.sandbox/loomy-captures/real-windows*/`, and the shipped sources were read out
of `app.asar` beside them. Where a value could not be confirmed it is absent
rather than invented.

What the captures settled, and what changed because of them:

- **Auth is per plane.** The chat plane carries `Authorization: Bearer <session>`
  and *no* `token` header; the catalog, the two points paths and onboarding
  carry `token` and no `Authorization`; the draw path carries both. The plugin
  used to send both everywhere.
- **`Content-Type` carries no charset.** The client sends bare
  `application/json` — CJK in the body and all — and the vendor answers 200.
  The plugin's `;charset=utf-8`, with a comment claiming the upstream reads GBK
  without it, was not load-bearing and was itself a tell.
- **`Accept` differs by path**: `*/*` on chat (that is opencode's, through
  `@ai-sdk/openai-compatible`), `application/json` on the catalog and on a draw.
- **The attribution headers exist**: `chatid` (a UUIDv4 stable per session),
  `msgid`/`turnid` (the same value, per request), `invokeorigin` (`user` or
  `system`), `x-loomy-request-purpose`, and `x-session-affinity` (the harness's
  session id). magpie hands a plugin the session as `X-Magpie-Session`, so the
  chatid is derived from it: stable across a conversation, and shaped like the
  client's rather than like magpie's `magpie-<sha256>`.
- **`x-session-affinity` is the caller's id only when it could be opencode's.**
  A plugin cannot choose who calls it, and magpie forwards whatever session the
  agent named (`internal/gateway/gateway.go` `sessionOf`, nine header names), so
  the value may be opencode's `ses_…`, Claude Code's `cc-…`, a bare uuid, or
  nothing. All 8 captured requests carry `ses_` + 12 hex + 14 base62 — 30
  characters, opencode's own layout, which magpie mints the same way
  (`internal/provider/opencode_client.go`) and tests with a small low counter.
  So a value of that shape goes through untouched, and anything else is derived
  into that shape rather than passed on. Passing it on would name the caller
  (`cc-…` is a shape no Loomy client emits) *and* let a non-ASCII value kill the
  request locally: `new Headers()` throws on one, which the loader surfaced as a
  502 before anything was sent. Nothing has to be mapped back — the vendor
  echoes no session id at all (its response headers are
  `server`/`date`/`content-type`/`transfer-encoding`/`connection`/`cache-control`,
  its SSE ids are its own `cht…@dx…`), and the client's own bundle has no
  `x-session-affinity` string in it: it sends the value, never reads it back.
- **Two user agents, not one.** The gateway plane is reached through opencode,
  the account domain through axios; the captured strings are
  `opencode/1.14.22 ai-sdk/provider-utils/4.0.23 runtime/bun/1.3.13` and
  `axios/1.21.0`. magpie runs a plugin under bun with no UA flag, so without
  this every call would announce `Bun/1.4.2`.

Two things are deliberately *not* the client's, and both are written down where
they are set: the purpose is always `chat.message` (a plugin cannot tell a chat
from a title generation or a memory extraction; the client has 17 values —
`chat.message`, `chat.title`, `pet.comment`, `pet.reward`, `kb.vision`,
`kb.audio`, `kb.summary`, `kb.embed`, `search.web`, `image.generate`,
`assistant.completion`, `assistant.asr-correct`, `memory.extract`,
`memory.recall`, `memory.dream`, `skill.evolution`, `skill.curator` — recorded
here rather than as a set in the code, because nothing in the plugin can ever
choose one), and the UA is a pinned literal rather than something discovered,
because magpie does not tell a plugin which opencode it runs under.
`LOOMY_CLIENT_UA` and `LOOMY_ACCOUNT_UA` override both.

The same captures narrowed a body rewrite. The plugin turned *every* DeepSeek
image part into an `<image_base64>…</image_base64>` text marker; the client
sends a plain `image_url` part to the current models and they read it (measured:
four parts in one user message, vendor 200, the model describing the
screenshot). This fork first dropped the rewrite entirely; upstream kept it for
the old line only, and that is what is here now (plugins#811, plugins#1139):
`deepseek-v4-flash` and `deepseek-v4-flash-0731` still get the marker, while
`DeepSeek-V4.1-Flash` and `deepseek-v4-flash-1017` keep their parts as sent. The
rule is `prefersTagFormat`, `packages/loomy/index.mjs`.

One consequence worth stating plainly: `packages/loomy/README.md` is left as
upstream wrote it, so its chat bullet still claims the old shape — that
`charset=utf-8` is required ("without it the upstream reads GBK") and that
DeepSeek images *become* `<image_base64>` markers. The first is false; the
second is true only of the old deepseek line. The rule at the top of this file
is what keeps the package README untouched; this paragraph is where the
correction lives instead.

One thing this does *not* establish. `packages/loomy/fake.mjs` now enforces the
same per-plane split the captures show, so the suite fails if the plugin drifts
back to sending both credentials everywhere. A green run therefore means the
plugin matches the captures — not that the real gateway requires the split. The
client proves the new shape is accepted; nothing proves the old one is refused.
That is what a live run on a real account is for.

`package.json`'s `files` gains `headers.mjs` too.

### What the public ports say, and where they are not the client

Four public repos carry a Loomy client (`xxhhlk`, `Patrick130306`,
`xingluoyuankong` — the last two share their header builder line for line — and
`Buddy2api`, which is a seven-channel gateway rather than a `loomy2api` fork).
They are useful as a second opinion on *field names*, and they are not a second
opinion on *client behaviour*: each one is a gateway that has to make the
upstream **accept** a request, so its header builder sends the union of
everything accepted rather than the subset the client actually sends.

`Buddy2api` is worth naming separately because it is the only one of the four
that writes `X-Loomy-Request-Purpose` itself rather than forwarding it, and it
still gets the plane wrong in the same direction: one `model_headers()` serves
chat, `/models` and `/points/records` alike, with `Accept: application/json`
and a hard-coded `purpose="chat.message"` even on the points read. It also
invents a per-account device id (`devid = "web-<16 hex>"` where the client's
`_makeBase()` sends the constant `"web"`), skips the SMS sign-in entirely
(password only), and has no `/points/first-login` — its "claim" just reads
`dailyBalance` back and reports `already_claimed`. Two things it does
independently confirm: the same AK/SK pair this plugin decrypted out of
`.env.prod`, and the same nine-line string-to-sign in the same order. Its tests
use mocked upstreams ("上游与登录均使用模拟响应，未调用真实账号"), so it is not
evidence of live behaviour either.

Where they contradict the captures, the captures win:

| they send | the 0.9.39 client sends |
|---|---|
| `Authorization` **and** `token` ("session 模式双写") | `Authorization` only — `token` on 0 of 8 captured requests |
| `Accept: application/json` | `*/*` |
| no `User-Agent` of its own (stdlib `http.client`, or httpx's `python-httpx/…`) | `opencode/1.14.22 ai-sdk/provider-utils/…` |
| nothing for `ChatId`/`MsgId`/`TurnId`/`InvokeOrigin`/`X-Session-Affinity` unless the caller sets them | all five, on every request |

Their `X-Loomy-Request-Purpose` list of 17 is identical to ours, and their
`traceparent` / `loomy-version` shapes match, so those parts corroborate.

Two claims of theirs are wrong and were checked instead of copied:
- "`/models` declares `reasoning_efforts`, defaulting to `low`". The field does
  not appear in the client at all (`reasoning_efforts`,
  `default_reasoning_effort`, `reasoningEfforts`: 0 hits in the 231 MB
  `app.asar`, in a search where `useSessionAuth` returns 31). The client's
  picker is the fixed `low|medium|high`, default `medium`. Whatever the
  catalogue holds, the client does not read it.
- "`reasoning_effort` has no effect; only a `/no_think` prefix does". The client
  sends `reasoning_effort` and nothing else — `/no_think`: 0 hits in the client.
  That rewrite is for their own callers, not a client emulation.

Where they name a field we got wrong, they are right: the catalogue's output cap
is `max_output_tokens`, and the client's mapper reads
`limit.output → max_output_tokens → max_completion_tokens`. This plugin read
`max_tokens`, a spelling the catalogue never uses, so the output limit was empty
for every model discovered live and only the hard-coded `STATIC_MODELS` numbers
ever showed. `Buddy2api`'s `capacity_fields()` is a fourth independent reading of
the same names. Fixed, with the fake serving the catalogue's real spelling.

### The two point wallets, added up

Loomy reports two balances and they are not alike: a **daily grant** of 5000
points per account, refreshed by the vendor on the day's first login and worth
nothing after Beijing midnight, and **permanent points**, which differ per
account and never expire. The vendor spends the grant first and the wallet only
once the day is gone — so the grant decides who answers, and the wallet decides
only among accounts whose grant is already gone.

Upstream solved this in 0.1.6 by adding the two up into one window, so that is
what this fork does now too (`totalOf`, `packages/loomy/index.mjs`), and the
fork's own non-aside day window is gone:

- **`积分合计`** is what routing reads — spent of spent + left, renewing at
  Beijing midnight with `resetsAt`/`span`, and naming what is lost at midnight
  (`runsOutAt`/`runsOut`) when any daily credits are left. An account is used
  up only when both wallets are, which is the point: a spent day no longer
  benches an account its permanent points would still pay for (gocccy0 on X).
- **Both wallets are `aside: true`**, beside it, so nothing else carries a
  share and `Allowance.For` sees exactly one window.
- **The daily wallet's `used` is a share, and its `amount` what was spent**
  (plugins#889): sent as a count and as what was left, a cap read 800 spent as
  800% and an amount read compared the credits left with the cap. Upstream
  0.1.5 fixed the same two fields the same way, so that change of this fork's
  is now upstream's.
- **Without the limit pair the daily wallet is an amount, not a share** — a
  made-up limit would always read as full.

`display` is `${left} credits left` — the number the card shows, which is also
what m02926 asked for ("显示剩余多少即可"), and it comes from upstream's own
`totalOf`.

### What a listed model says it can do

The models hook and the config hook are not read alike. magpie's host turns a
**config** model's `reasoning`, `tool_call` and `modalities` into the shape it
reads (`capabilities.reasoning`, `.toolcall`, `.input.image`), but a model the
**models hook** returns is passed through as it came (`host.js` `rowOf`).
Loomy's hook returned the config's spelling, so every model models.dev doesn't
know — `deepseek-v4-flash-1017` among them — went to an agent as text alone: no
images, no reasoning, no tool calls. Upstream 0.1.8 fixed this (#1141) and this
fork follows it (`listedModel`, `packages/loomy/index.mjs`): the vendor's
`capabilities` go into the runtime shape over whatever was known of the model,
so what the vendor doesn't mention keeps its old value rather than turning
false.

Checked with `bun test packages/loomy` (103 tests, 373 assertions): the total
carries and both wallets step aside, a spent day with permanent points left is
not used up, a fresh day reads 0% and an empty one 100%, spending under a
balance over every grant counts as used, a reply without the pair is an amount
without a limit, and the vendor's capabilities arrive where the host reads
them.

## `codearts`: the IDE agent kernel's request shape

The CodeArts IDE does not send its model requests from JavaScript: an agent
kernel (`resources/bin/agent-kernel.exe`) makes them, and it names itself
differently from the plugin on eight points. Most are `shapeOn()` gates in
`packages/codearts/index.mjs`, all off unless the switch is on; two live in the
signer and the check-in instead, for the reasons below:

| | upstream's plugin | the IDE kernel |
|---|---|---|
| thinking | `thinking: {type: "enabled"｜"disabled"}` | `enable_thinking: true｜false` |
| session | `Chat-Id` and `Session-Id` beside `x-ot-session-id` | `x-ot-session-id` alone |
| parent | `x-ot-parent-session-id: ""` | the session id itself |
| signature | `x-sdk-content-sha256` and `content-type` in the signed set | `host;x-sdk-date;x-security-token` only |
| usage | nothing | `stream_options: {include_usage: true}` |
| token | the STS token once, as `x-security-token` | also as `x-auth-token` |
| identity | none | `plugin-name`/`plugin-version`/`ide-name`/`ide-version` (all `codearts_space`, `0.2.9`), `x-ot-client-type: desktop`, `x-ot-client-version`, `traceid`, `client-ip`, `user-msg-id`, `created-time`, `model-id`, `model-name` |
| check-in | `channel=IDE` | `channel=DESKTOP` |
| session state | no heartbeat | `PUT /snap-manager/v1/chat-session/heartbeat?status=busy｜idle` |

Nothing else in the request changes: the same host, the same
`SDK-HMAC-SHA256` signing, the same `maas_type` for a benefit-pool model. The
kernel sends `tool_stream: true` beside `enable_thinking`, which the switch
adds too.

The trace header differs in shape as well as in name: the kernel sends
`x-snap-traceid: <uuid>_<host suffix>` and repeats the trace as `traceid`,
where upstream sends bare hex in `x-snap-traceid` and nothing else.

The heartbeat is deliberately small — `busy` before the chat, `idle` after,
empty body, the same three signed headers, plus `accept`, `content-type`,
`user-session-id` and `x-snap-traceid`. It is best effort throughout: a failed
beat changes nothing the caller sees, and the `idle` one is not awaited.

The two gates outside `index.mjs`'s header block are the signer's
`omitContentType` (the kernel does not sign `content-type`, though it still
sends it) and `opsChannel()` (the check-in's `channel` word).

The switch is `request_shape_ide_0_2_9`, declared in
`packages/codearts/extras.mjs` beside `extendCodeArts`; `index.mjs` reaches it
in a handful of marked places — an import, the gates, and the
`return extendCodeArts(` at the bottom — so following upstream's `index.mjs`
never has to merge past the new code. `auth.methods` is a getter (it answers which sign-in methods this
machine has), so the wrap carries it over with `keepGetters` rather than
freezing one answer.

The one place the switch does *not* reach is the signer's other callers. IAM's
phone lookup, the opengw benefit claim, the trace queue — those are the
plugin's own routes to the same account, not the kernel's, so they keep
`x-sdk-content-sha256`, `content-type` and the upstream signature whatever the
switch says. The signer takes both as arguments (`omitContentHash`,
`omitContentType`), and only the chat transport passes the switch's answer.

**The `user-agent` is not one of the eight, and it is not behind the switch
either.** Upstream 0.3.32 (e7062b3d) found that Huaweicloud's WAF answers
`user-agent: magpie/<version>` with `403 {"error_code":"TM.00000001","error_msg":
"网络繁忙，请稍后重试"}`, while no UA, `curl/…` and `codearts-agent/26.9.902` all
pass — `magpie provider test` passed too, because that path sends no UA at all.
The plugin now sets the agent kernel's own UA on every chat:

```js
headers.set("lang", "en")
headers.set("user-agent", CHAT_USER_AGENT)   // ai-sdk/provider-utils/4.0.21 runtime/bun/1.4.4
```

It sits outside the `shapeOn()` block on purpose: the WAF refuses the *prefix*,
which has nothing to do with which shape the request asks for. The UA is not
part of the signed set, so upstream sets it after signing. The IDE's own
`plugin-version: 0.2.9` headers stay as they are — those are the extension's
claim, the UA is the JS stack's, and the two are read off different things.

Until this merge the fork had no UA of its own at all, so every chat went out as
`magpie/<version>` from `internal/gateway/gateway.go`'s
`req.Header.Set("User-Agent", userAgentFor(p, ua))` — a plugin account is
`Account != nil`, so `PassesUserAgent()` is false and `userAgentFor` answers
`magpie/` + `Version` — carried through `pluginFetch` and `host.js` untouched.
That is why CodeArts chats could come back 403 while `provider test` said the
account was fine.

**A `403` is not a verdict on the sign-in unless the body says so.** `0.3.32`
also taught the plugin that `TM.00000001` is the WAF talking, not the account:
`gatewayRefusedResponse` answers it as `503` with `X-Magpie-Sign-In: kept`, so
magpie keeps the account instead of marking it 登录已失效. Upstream `0.3.30` did
the same for `InferHub.ModelArts.81011.403` — a content refusal becomes a
`content_filter` `400`, and the group moves on to its next member rather than
resting the account. The fork had neither before the merge, and its
`withSignInMark` marked *every* `401`/`403` expired.


## `officeace`: the claim signs one header fewer

`officeace` is the second provider of the `codearts` package, with a card and a
switch of its own — `request_shape_officeace_1_8_1`. The switch does one thing:
the daily claim stops signing `x-subscription-type`.

The client signs that header on reads and not on the claim. `GET
/v1/subscription` goes out as
`SignedHeaders=host;x-project-id;x-sdk-date;x-security-token;x-subscription-type`;
`POST /v1/subscription/bonus/claim` goes out as
`content-type;host;x-project-id;x-sdk-date;x-security-token` — no
`x-subscription-type` at all, signed or sent. Upstream signed and sent it on
both. Measured 2026-11-20 on the OfficeAce 1.8.1 client.

Everything else about the claim is already right and stays as upstream has it:
the path (`/v1/subscription/bonus/claim`), the method, the empty body, and
reading the answer's `bonus_skus` for the points. Reads keep the header in both
shapes.

**The second reading is now upstream's too, so this fork keeps only what it
adds.** Upstream's `provider.models` hook used to read a 401 from the model
catalog as a dead sign-in and throw `signIn: "expired"`, so the card said
*登录已失效，请重新登录* the moment it first drew the model list — right after
signing in, which is when it is least likely to be true. That catalog is not
authenticated with the sign-in: it carries `Basic base64(appKey:appSecret)`, a
pair **derived** from the sign-in by the permission check and cached for six
hours, so a refusal means the derived material went stale or was never minted.
Upstream accepted this in #1246 (`codearts` 0.3.26) and the 0.3.33 merge took
it: log it, hand back the card's own table, keep the sign-in. That is now the
*floor*, and `officeace`'s switch only decides how often the question is asked
— the next section.

**The heal the fork used to carry is still here, upstream's own.** A pair that
was never minted is still minted before the catalog is given up on
(`withOfficeAceMaas` at `packages/codearts/index.mjs:5622` in the model list,
`:5826` in the sign-in loader), and a chat that is refused renews and retries
once (`officeAceChatFetch`, `:5236`). The catalog's half is not the switch and
never was — `model_app_key` absent means "never minted", so mint it, which is
what upstream says too. What the fork no longer does is treat a *stale* pair as
worth a second CLAW round trip on every listing — that is the cooldown.

**One gate, and it is only about the claim.** `signOfficeAceV11` reads
`shapeOn("officeace")` once, at `packages/codearts/index.mjs:4682` — the claim
drops `x-subscription-type` — plus the `return extendOfficeAce(` at `:5944` and
the import. The model list's gate is *gone*, because the cooldown replaced it:
the fork's catalog answer is the same whether the switch is on or off, so there
is nothing there left to ask.

**The two switches do not reach each other.** `WIRE_SWITCHES` names the
provider each key belongs to, because magpie asks `option(provider, key)` and
both cards live in this one package: an unbound list would let either card's
switch turn the other's requests on. `shapeOn()` is keyed by provider for the
same reason.

**In OpenCode** there are no switches, so `shapeOn()` has no reader and reads
false: the request keeps upstream's shape. That is the opposite of `raccoon`
and `loomy`, and deliberately — those two are the only shape their vendor's
client has, while this one has two, and the one the fork is built on is
upstream's.

What the switch does not carry: the model list's capabilities, the credit
windows, the check-in, the renewal. Those are readings of what the vendor
says, not shapes of the request. In particular `packages/codearts/index.mjs`
declares images only for the five ids measured to take them (`MULTIMODAL` at
`:382`, `isMultimodal` at `:389`) and every other model as text-only
(`TEXT_ONLY` at `:381`, `image: false` said out loud rather than left out,
which magpie reads as unknown) — the kernel's own `multimodalModels` list,
measured 2026-11-23. The `-vl` ids are left out of that row on purpose
(`parseModelInfo`, `:2776`: they are vision-only and refused a plain chat).
That is a change of its own, not this switch — upstream 0.3.25 brought the
five, and `packages/codearts/README.md` says which of them were measured
(`:172`, `:381`).

Checked with `node --test packages/codearts/index.test.mjs` (244 tests, all
passing) and `node --test packages/codearts/extras.test.mjs` (20 more, which
open the switches, count the reads a listing costs, and look at what moves) —
with the switch off, which is what a test's plugin gets, every assertion
upstream wrote still holds: the `thinking` body, the signed header set, one
`Chat-Id` per account, and the 400-retry that drops the thinking field.

## `officeace`: a catalog that failed is not asked again

Upstream #1246 stopped a refused catalog from reading as a lost sign-in. What it
did not change is how often the question is asked. magpie calls
`provider.models` on every listing — the card, a provider re-list, a migrate, the
routes a chat picks by — and each call re-reads the catalog and the rates table.
When the pair is refused, every one of those calls costs two round trips to the
vendor and produces the same "no".

Measured on `runtime.log` from 2026-11-30T14:54Z to 2026-12-01T03:01Z, one
account: **1500** `目录拉取失败，回退静态表` lines, **1447** CLAW
`client-permission-validate` calls, **405** failed pair re-reads — one refused
catalog and one CLAW read per listing, twelve hours running, and the same pair
refused every time.

So a failure is now remembered. `packages/codearts/extras.mjs` keeps one entry
per account **and per Basic pair**, and two ladders because the two failures are
not the same thing:

- **A pair that was refused** (`401`/`403`) is answered by re-minting it, which
  takes minutes: **1 minute**, then 5, then 30. Strikes count up per pair, and
  only a read that answers clears them. A failure more than 30 minutes after the
  last one is a new episode and starts over, so a pair refused once a week never
  climbs to the top step.
- **A vendor that did not answer** — a 5xx, a timeout, a reset — usually comes
  back by itself, so its first wait is **30 seconds**, then 2 minutes, then 5.
  Sharing one counter with the refusals would either send a flapping vendor to
  half an hour or let a refused pair keep hammering the permission check.
- While a cooldown holds, `provider.models` answers straight from the card's
  own table: no catalog read, no rates read, no CLAW read.
- **A renewed pair is a different question**, so it is asked at once. The pair is
  part of the key (`oauth`'s `model_app_key:model_app_secret:maas_base_url`), so
  a new sign-in, a rotation, or the pair `officeAceChatFetch` heals on a 401
  reaches the catalog without waiting the cooldown out. That is the case the
  cooldown must never delay: a pair that changed has not failed yet.
- The answer says so too: a cooled listing carries `Symbol.for("magpie.fellBack")`,
  the same mark zcode and devin use, so magpie's card shows the table as the
  plugin's defaults rather than as the account's own list (`host.js:1867` —
  `out.fellBack = ... || next?.[Symbol.for("magpie.fellBack")] === true`). Before
  this, a refused catalog came back as a plain table and the card could not tell
  it from a real one.

**One read at a time.** Every listing that arrives while a read runs joins it
(`oneCatalogRead`) instead of opening its own socket. This is not the cooldown:
it covers the first burst, before anything has failed. Measured 2026-12-01,
sixty-four listings of one account all gave up at the same instant, three and a
half milliseconds apart, because all sixty-four had waited out the same timeout
side by side. The notice and the strike belong to the read and not to each
listing, so a burst that shared one failure says so once and counts one strike
rather than eight.

**The read fits inside magpie's budget.** `OA_CATALOG_BUDGET_MS` is 15 s, spent
across the catalog and the rates table (`withinBudget` gives each request what
is left of it). magpie allows one provider's model list 20 s
(`host.go`'s `pluginListWait`) and throws away an answer that came late —
`host.js` writes `infos` only when the answer arrived in time (`!p.late`), so a
catalog that spent 30 s per request answered nobody and was asked again on the
next listing. The three requests this path can make now spend one budget
between them, and a read that hangs gives up inside it (`options.budgetMs` is
the seam the test uses to do that in milliseconds).

The clock is a seam (`officeAceBase`'s `options.now`, as `codeartsBase` has
had), so the tests move time instead of sleeping. The budget deliberately reads
the wall clock, not that seam: a fake reading of it would time every request out
at one second. Nothing else about the sign-in moved: `auth.refresh`,
`auth.loader`, `officeAceChatFetch`, `usage` and `checkin` are upstream's, and a
sign-in that really ended is still told by chat, usage and check-in answering
401 — the cooldown only ever covers the catalog read.

Checked with `node --test packages/codearts/extras.test.mjs` (20 tests): the
same pair listed twice reads the catalog once, a renewed pair reads it again at
once, a clock past the wait reads once more, a 503 is remembered on its own
shorter ladder, eight listings that arrive together share one read, a burst that
shared a failure says so once and counts one strike, and a read that never
answers gives up inside the listing's budget and is remembered as a vendor that
did not answer. A 400 naming the pair is still a refusal; a 500 is not.

## `codearts` and `officeace`: the total says what is left

Both providers report one window that routing reads — this package's `总积分`
and OfficeAce's, which carries the same name — every bucket beside them `aside`
— and neither said a balance, so magpie had nothing to order an account of one
provider by once the shares tied. `raccoon` has said one since the day's split
(`balance` on both readings of `每日积分`), and magpie reads it in `byLeft`:
seats in one provider's one unit go by what they have left, most first.

The two windows now carry it (`creditWindow` and the aggregate in
`fetchOfficeAceUsage`, both in `packages/codearts/index.mjs`). Nothing else
changes: the share, the amounts, the display and the aside marks are upstream's.

One thing upstream moved underneath this since the fork first wrote it down:
OfficeAce's windows used to be named after their reading — `总积分 · 剩 3800`
— and 0.3.29 stopped that (`OA_TOTAL_WINDOW` at `:4941`, `nameOfficeAceBuckets`
at `:4951`), because magpie keys windows by name and the all-accounts strip
adds one name across accounts: a name carrying an amount made two accounts look
like two different windows. The name is now fixed and the amount lives in
`display`, where this fork's `balance` sits beside it. Buckets that share a name
(each day's 每日签到有礼, two months of one plan) are told apart by their Beijing
expiry date (`· YYYY-MM-DD 到期`), then by their place in the vendor's list
(`#2`, `#3`).

- **A balance of 0 is left out**, as raccoon leaves it out. `Allowance.Left`
  takes the *least* balance among a model's windows, and `allowanceOf` reads a
  balance of 0 as `used = max(used, 100)` — a total down to nothing would both
  drag the account's `Left` to nothing and file it used up on its own, which
  its share already says.
- **It orders only inside one provider.** `byLeft` keeps each unit's seats in
  the places its own seats take and leaves two kinds in `before`'s order
  between them, so a group of providers is not sorted by whose credits are
  larger — the amounts are not comparable (CodeArts credits are not
  OfficeAce's points, and neither converts to the other).
- **The card reads the balance first.** magpie's `quotaText` answers a balance
  before it answers a share (`app.js`: `if (w.balance != null) return t("{n}
  left", ...)`), so these two rows now say "还剩 3800 credits" where they said
  "200 / 4600 credits · 4.3% used". `quotaNoShare` counts a window with a
  balance as having no share to draw a bar from, so the bar goes with it. The
  count is still in the tooltip's `amount`/`limit`, and the expiry line
  (`runsOutText`) is untouched.

**What it does not do** is make a monthly pool outrank a daily one. Under
`pace` the codearts accounts still measure 0.14 points an hour against
raccoon's 0.85–1.06, because a 4700-credit month spread over 700 hours is a
smaller rate than 400 credits over 22 — the balance tiebreaks inside a
provider, and no further. Sorting three providers by "spend what expires
soonest" is the routing's job, not a window field's: under Smart the first key
is `Seat.Soon`, which `Allowance.Renewal` fills from `runsOutAt` when it comes
before the reset, and both windows already name it.

Checked with `node --test packages/codearts/index.test.mjs` (244 tests: the
package total with a balance, a spent one without, and an OfficeAce account
whose every bucket expired still carrying `used: 100` and no balance).

## `trae`: the client names its conversation twice

Trae CN's client writes the conversation id into `session_id` **and**
`conversation_id`, and says in `access_type` (always `0`) how the request
reaches the model. Upstream's plugin writes `session_id` alone. That is the
whole of the switch `request_shape_client_0_1_69`: with it on, `chatBody` adds
`conversation_id` and `access_type`, and both names carry the same id — one
conversation, named twice, not two.

It is one gate in `packages/trae/index.mjs`, marked `shapeOn()`, plus the
`return extendTrae(` at the bottom and the import; the switch itself is in
`packages/trae/extras.mjs`. `session_id` already came from
`conversationID()` (the account and the session, hashed behind a salt of its
own), so which id the client would have sent is not in question — only whether
it is said twice.

**In OpenCode** there are no switches, so `shapeOn()` reads false and the
request keeps upstream's shape.

Two things this fork changes in Trae that are *not* behind the switch, because
they are the account's life rather than the request's shape:

- **The session salt has to survive the process.** `conversationID()` derives
  a conversation's id from the account plus the session, hashed behind a salt
  read from `MAGPIE_TRAE_SESSION_SALT` or `~/.config/magpie/trae-session-salt`
  and written there if absent. In a container without a persistent volume the
  salt is new after every rebuild, so the same conversation reaches Trae as a
  new one each time — visible as one conversation split across several rows in
  the usage list. Set the variable or mount the directory.
- **Nothing else reads this machine unless the machine is there.** Three
  readings in the plugin look for a local Trae client — the sign-in in its
  `storage.json`, the device id for the check-in, the host facts those two go
  with. All three are skipped when the file is not there, and the check-in
  falls back to a derived device id, so a container with no client on it works.
  What it cannot do is claim to be a device it cannot measure; the derived id
  is the honest fallback, and Trae may or may not count it.

The Max variant of a model (`deepseek-v4.1-flash-max`) is this plugin's own
construction, not an id the vendor lists: the models hook offers it beside the
base id when the vendor's entry carries a `__max` detail, and a chat sent to it
is rewritten back to the base id with `max_tokens` and
`user_message_context.model_info.prompt_max_tokens` carrying the window. The
client has a `max_mode`/`is_max_default` flag pair in its model schema instead;
whether Trae wants one of those said explicitly is not established here, and is
left as an open question rather than guessed at.

Checked with `node --test packages/trae/extras.test.mjs` (6 tests). The rest of
the package's tests import `bun:test` and do not run under `node --test`, which
is what this checkout has; they are unchanged either way, since with the switch
off — what a test's plugin gets — `chatBody` sends exactly what it sent before.

## `helper/`: carrying sign-ins in from other tools

Both scripts read another tool's store and write magpie's
`plugin-auth.json` — the OpenCode `auth.json` shape magpie's plugin host
reads — so an account moves across as it is: no re-login, no vendor round
trip. Both are zero-dependency (`node:sqlite` and `node:crypto`, Node 22.5 or
later) and both take `--dry-run` and `--install`.

- `helper/durindoor-to-magpie.mjs` — DurinDoor's SQLite `providerConnections`,
  whose credential columns are AES-256-GCM under `<DATA_DIR>/master-key`.
- `helper/xiaohuanxiong2api-to-magpie.mjs` — xiaohuanxiong2api's
  `accounts.json`, for the `raccoon` plugin: the same vendor, the same
  credentials, a different shape.

## 中文

本仓库是 [magpie-community/plugins](https://github.com/magpie-community/plugins)
的 fork。上游的 `README.md` 与各软件包自己的 `README.md` 一律保持上游原样，
不做改动，这样从上游合并下来时不会撞上 fork 的编辑。fork 自己的增补只写在
这个文件里。

版本号是上游那三段加上 fork 自己的一位：一次 fork 发版写成
`<上游版本>-fork.<n>`，`0.2.36-fork.1` 就是上游发的 `0.2.36` 之上的第一次
fork 发版，`0.2.36-fork.2` 是同一版上又多了一处 fork 改动。`n` 只数 fork
自己的发版，从 1 开始，每改一次加一。上游发了新版本，base 跟着走、`n` 重回
1（`0.2.37-fork.1`）—— semver 本来就把它排在所有 `0.2.36-fork.*` 之后。

这个后缀是有用的：semver 没有第四段，而 fork 若沿用三段式自己加号，magpie
会把那个号读成比它基于的上游版本更旧的版本。`-fork.<n>` 是预发布，因此
`0.2.36-fork.1` 排在 `0.2.36` **之前** —— 这是对的，不带 fork 改动的才是上游
那一版 —— 又排在 `0.2.37` 之前，所以上游一旦前进仍然算更新。同理本 fork
不用 build metadata（`0.2.36+1`）：semver 认为 `0.2.36+1` 与 `0.2.36+2`
相等，第二次 fork 发版会看起来和第一次是同一个。

有个后果要知道：带后缀的版本对 magpie 是**固定**（`Pinned`）的 spec，所以
fork 发版从不自动更新 —— Plugins 页会提示有更新，由人来装。这对 fork 正合适，
因为这些版本号上游从来没发过。

base 是 fork 改动落地时上游的那个版本，不是 `packages/*/package.json` 上次写的
那个：本 fork 会合并上游发布再重读它们，若某次合并带进了上游自己的版本号提升，
就必须顺手把 base 抬上去（并把 `n` 归 1）。

三个包的入口都用上游那一套，不用 fork 自己的：`main` 是 `./opencode.mjs`
（五行，把具名插件再导出一次，给 OpenCode 1.x），`exports["."]` 是
`./opencode2.mjs`（`{id, setup}` 的默认导出，给 OpenCode 2.x，从
`scripts/opencode2.mjs` 逐字节复制，`scripts/check.mjs` 校验两者一致）。fork
发版把这两个文件连它自己新增的模块一起列进 `files`；`index.mjs` 位置不动，
正是这两个文件要再导出的东西 —— 于是 fork 的改动与上游的发版互不碰面。

### 五张卡片各一个开关，开关管的是请求形状

本 fork 的五个插件都把与上游的差别收在 magpie 开关（`auth.options`）后面，
默认关闭：关＝上游本来发的请求，开＝厂商自己客户端发的请求。`codearts` 与
`officeace` 是同一个包里的两个提供商、各有一张卡片，所以各带一个开关。开关
画在提供商编辑器的模型列表下面 —— 提供商 › 编辑 › **插件选项** —— magpie 边用边
读，打开后下一笔请求即生效，不重启任何东西。

| 插件 | 开关 | 打开的含义 |
|---|---|---|
| `workbuddy` | `request_format_2108` — *Send as CodeBuddy CLI 2.108.1* | 按 CLI 的形状发 |
| `raccoon` | `request_shape_desktop_1_1_5` — *Send as the Raccoon desktop app 1.1.5* | 按桌面端的形状发 |
| `loomy` | `request_shape_client_0_9_39` — *Send as the Loomy client 0.9.39* | 按客户端的形状发 |
| `codearts` | `request_shape_ide_0_2_9` — *Send as the CodeArts IDE 0.2.9 agent* | 按 IDE 里那个 agent 内核的形状发，签到频道也用桌面端的 |
| `officeace` | `request_shape_officeace_1_8_1` — *Sign the daily claim the way OfficeAce 1.8.1 does* | 每日领取不再签名 `x-subscription-type`；目录被拒记下来，不再一次次重问 |
| `trae` | `request_shape_client_0_1_69` — *Send as the TRAE SOLO CN client 0.1.69* | 按客户端的形状发 |

开关只管**请求的形状**：请求头、请求体的改写、流的包装。插件从厂商读回来的
东西 —— 积分窗口、模型列表、签到、登录态的续期 —— 不在开关后面，因为把它们
关掉是让插件对账号说谎，而不是换一个客户端发请求。

有一处刻意的例外，而它管的是"把一个答复读错"、不是"读什么"：`officeace`
的开关还决定**模型目录被拒**意味着什么。上游当成登录态已死，客户端那边的
读法是派生出来的 MaaS 密钥过期了。两种都是对"已经回来的答复"下的结论，把它
放在开关后面不算藏事实 —— 下面那一节逐条写了动的是什么。每一节下面写了那条
线画在哪里。

**在 OpenCode 里没有开关**，因此插件改读 OpenCode 有的东西：`raccoon` 与
`loomy` 在那里保持厂商客户端的形状 —— 正是它们开关打开时要求的东西，所以
`input.magpie` 缺席被读作"开"而不是"关"（各自的 `extras.mjs` 里叫 `shapeOf`）；
`workbuddy` 则按安装 tuple 里的 `requestFormat` 取值，那里没写时发 magpie 自己的
形状（`index.mjs` 的 `formatOf`）;`codearts` 与 `trae` 反过来 —— 没有 `magpie`
时读作"关"，发上游的形状（各自 `extras.mjs` 里叫 `shapeOn`）。这两家与另两家
的取法相反是有意的：`raccoon`/`loomy` 的厂商客户端只有一种形状，而
`codearts`/`trae` 有两个，本 fork 站在上游那个上。

开关不带 `default: true`，所以新装的插件发的是上游的请求，直到有人把它打开。
magpie 把选项的 label 截到 60 字符、description 截到 300（`host.js` 的
`shown`），超长的部分静默丢掉；带开关的插件在测试里断言四种语言都在限内
（`codearts`/`trae` 的选项是逐条量过的：label 最长 38、description 最长 280）。

- **`workbuddy` 的 CodeBuddy CLI 2.108.1 请求形状**：可以按官方 CodeBuddy
  CLI（`@tencent-ai/codebuddy-code` 2.108.1）的形状，而不是桌面客户端的形状，
  向中国版发对话请求。在 magpie 里它是 provider 编辑器里的一个开关（`auth.options`，
  WorkBuddy › Edit › **Plugin options**，在模型列表下面）：`request_format_2108`
  打开即按 CLI 形状发送，关闭即按桌面端形状发送；下一笔请求就生效，不重启。
  中国版的 AI 版不声明这个开关（AI 版只有一种形状）。在 OpenCode 里没有开关，
  形状来自插件 tuple 的第二项：
  `["@magpie-community/opencode-workbuddy-auth", { "requestFormat": "codebuddy-2108" }]`。
  开关压过 tuple（有开关的宿主就是用户设过开关、看不见 tuple 的那种）；没有
  开关打开时 tuple 的值照旧生效；默认值 `"magpie"`（即该选项出现之前每个请求
  的形状），写了不认识的值也按 `"magpie"` 处理。第三种形状 = 旁边再加一个布尔
  开关，按列表顺序最新优先——magpie 在开关变化时不回调插件，所以做不出"最后点的
  那个赢"。九个请求头、不压缩、强制流式并把分片拼回一个完整回复、
  `reasoning_effort` 的处理、`max_tokens`/`max_completion_tokens` 按模型区分，
  细节见上一节；形状本身在 `packages/workbuddy/codebuddy.mjs`，
  `packages/workbuddy/format.test.mjs` 把它钉在真实的抓包上。
- **`raccoon` 的桌面端请求形状，一个开关**：本 fork 对发出的对话所做的一切 ——
  桌面端的请求头、按模型分派的 thinking、`max_tokens` 下限、`stream_options` ——
  都挂在一个 magpie 开关上，默认关闭。在 magpie 里它是 provider 编辑器里的
  `auth.options`（Raccoon › Edit › **Plugin options**，在模型列表下面）：
  `request_shape_desktop_1_1_5` 打开即按桌面端 1.1.5 的形状发送，关闭即按上游
  的形状发送；下一笔请求就生效，不重启。在 OpenCode 里没有开关，请求保持桌面端
  形状 —— 也就是这个开关所要的东西，所以 `packages/raccoon/extras.mjs` 的
  `shapeOf` 把"没有 `input.magpie`"读作开启而不是关闭。开关不管：vision 白名单与
  选择器的回落项、`refresh_conflict` 的愈合、手机端赠分与签到分诊 —— 那些是读
  厂商说了什么，不是请求的形状，关掉它们只会让插件对账号说谎。
  `RACCOON_USER_AGENT` 仍可覆盖开关装上的 UA，空串则保留 magpie 自己的。
- **`raccoon` 的续期只认本席位自己的账号，签到会回读**：两件事都是对厂商回答的
  读法，与上面那个开关无关。桌面端一次只登一个账号并轮换自己的 refresh token，
  所以一个被搬走的 token 可能替别的账号回答；照收就把席位记到了那个账号名下、
  显示的是它的积分（上游 #166）。`callRefreshApi` 现在带上席位登录时的 uid
  （`expectedUid`），不是同一个就拒收 —— 本地凭据原样保留、席位不标记过期
  （`signIn: "kept"`），之后的重试仍能回答自己的账号。签到则在领取后**再读一遍**
  积分流水：流水写在发放之后、滞后一两分钟，所以领完立刻读会把已经发放的一天
  判成未发放；现在领完回读，流水仍滞后时用 `setting_info` 里厂商自己的发放标记
  兜底，且每天只计一次 —— 下一次调用仍带着该标记时不会重复计。同一账号的并发
  签到共用一次执行（`checkinInFlight`）。
- **`raccoon` 请求的其余部分**：User-Agent 只是差异的一半。桌面端的对话请求
  不是它的 JavaScript 发的——Electron 把配置写出去，由打包进应用的 CPython
  侧车（`resources/box-agent-runtime/`）用 `openai` 2.8.0 SDK 经 httpx 发出。
  也就是说请求形状由 PyInstaller 归档里的 Python 代码决定，而插件此前一直在
  猜。现在这些实现在 `packages/raccoon/vendor-wire.mjs`：SDK 的六个
  `X-Stainless-*`（其中架构一项没人猜得对——Windows x64 上 SDK 报
  `other:amd64`，因为 `get_architecture()` 只映射 `arm64`/`aarch64`、`arm`、
  `x86_64`，而 Windows 的 `platform.machine()` 说 `AMD64`）；五个
  `x-client-*`（`@raccoon/office-desktop`、`official`、`v1.1.5`、系统版本、
  `desktop-windows-x64`——同一台机器的第二种拼法，与紧邻的 SDK 不一样；不发
  device id，因为应用没有；版本号不是严格三段式时只丢那一个头；非 ASCII 名字
  回落 `raccoon`；且这些只发给 `xiaohuanxiong.com`，`RACCOON_CLIENT_HEADERS_HOSTS`
  可为中继放行）；四个 `X-RACCOON-*` 轮次头（插件没有 session，会话 id 由对话
  首条消息推导，同一对话每轮相同，与应用自己的 id 行为一致；`Call-Kind` 不发，
  因为它的值来自应用的上游调用方，`box_agent` 里根本没有 `chat` 字面量，凭空
  写一个就是猜，而调用方不传时应用也不发这个头）；`X-Org-Code`（取自 auth 记录
  的 `office_identity`，团队席位发、个人席位不发，所以它缺席才是常态）；
  `Accept-Encoding: gzip, deflate`（httpx 的默认值，Node 的 fetch 否则会换成
  `br`/`zstd`）；**按模型分族的 thinking**——这是唯一一个真 bug：插件过去对所
  有模型都写 `extra_body.thinking.type`，但只有 deepseek 和 doubao 读它；qwen
  读 `enable_thinking`；kimi-k3 与 glm-5.3 那对收 `reasoning_effort`，且「关」
  是 `low` 而不是 `none`；gemini 与 gpt-6 里有不能被告知「关」的模型
  （`gemini-2.5-pro`、`gemini-3.1-pro`）；带 function 工具的 gpt-6 一律
  `none`；sensenova 默认 `none`，只有一个实测模型默认 `low`。插件只看得到
  agent 写在 body 里的意图，所以没有 thinking 意图的 body 原样放过，而不是替它
  编一个；以及每个流式请求的 `stream_options: {include_usage: true}`。
  这些值的来源不是读代码，而是跑应用自己的字节码：
  `helper/raccoon-vendor-fixture.mjs` 解开 asar 与 PyInstaller 归档，
  `helper/raccoon-vendor-fixture.py` 从里面执行 `platform_headers`、
  `ClientInfo.headers_for_url`、`_agent_headers`、
  `_apply_thinking_params` 并打印返回值，
  `packages/raccoon/testdata/vendor-desktop-1.1.5.json` 就是那份输出，
  `vendor-parity.test.mjs` 把模块钉在它上面。重新生成需要 CPython 3.12 与
  应用的 zip，CI 两者都没有，所以 JSON 入库、`--check` 是本地工具。
  无法对齐的两项记在 `KNOWN_DIVERGENCES`：`host` 与 `content-length` 不同，
  因为中继不是应用、body 也不是逐字节相同；`Connection: keep-alive` 则按 httpx
  的默认值照发，只是 fetch 会不会转发禁用头由传输层决定（Bun 会，Node 的
  undici 不会），因此不算插件主动的偏差。
- **`helper/` 里两个迁移脚本**：把 DurinDoor 的
  SQLite `providerConnections`、以及 xiaohuanxiong2api 的 `accounts.json`，
  转写成 magpie 的 `plugin-auth.json`，账号原样搬过来，不用重新登录、不碰
  厂商接口。两者都零依赖（`node:sqlite`、`node:crypto`，Node 22.5 起），
  都支持 `--dry-run` 与 `--install`。
- **`raccoon` 的日积分先于永久积分用完**：厂商把两种积分分开——
  `/api/web/points/v1/balance` 在总额之外还回 `daily_points` 与
  `reward_points`：前者是当天赠送（签到 300），过了北京时间午夜作废；后者连同
  包月、充值一起永不过期。流水从另一侧说同一件事：`daily_grant` 带
  `expire_at`（当天 23:59:59+08:00），`reward_grant` 不带。插件原先只报一个
  `Credits` 窗口（总额），magpie 因此只有一个数字，无法把「今天还有额度」的
  账号排到「没有」的后面：已经有大量永久积分的账号会一直靠前，而没人花掉的
  日赠送在午夜白白过期。现在拆成两个窗口，各按自己的时间说话：
  - **`每日积分`** 代表当天。有未过期的 `daily_grant` 说明当天额度多少时，
    它是一个 share（`used`，0–100）加计数，按北京午夜重置（`resetsAt`）、
    `span: 86400`；没有时（流水读不到，或当天还没签到）只带余额——编一个上限
    永远读成满格。当天用完又无据可依时是 `used: 100`：这是「已知用完」的账号，
    而空窗口列表会被当成未知。
  - **两种读法都带 `balance`**，所以无论流水读没读到，卡片说的话都一样。
    magpie 的 `quotaText` 先看余额再看 share（`app.js`：
    `if (w.balance != null) return t("{n} left", ...)`），于是流水读得到和读不
    到的账号都显示「剩余 519 积分」，而不是一个 `519 / 600 · 剩余 100%`、另一
    个只有总额。余额为 0 时不带：`Allowance.Left` 取同一单位里最小的余额，当天
    只是用完、窗口却报 0，会把该账号的 `Left` 拉到 0，反而被钱包压下去。
  - **两种读法都说明当天何时结束**：`resetsAt`、`span`、`runsOutAt`。这不是装
    饰而是路由修复——窗口既不报重置也不报 span，`Seat.Soon` 就停在零值，而
    Smart 把「续期未知」的座位排在**所有报出续期的座位之后**
    （`strategies.go`：`case x.IsZero() || y.IsZero(): return y.IsZero()`），
    且是永久排后，于是只要池子里别的账号还有额度，它就永远不会被选中。只有
    `resetsAt`/`span` 也不够：当天额度在 23:59:59+08 就作废（`daily_grant` 的
    `expire_at` 指向那里），比它重置的午夜早一秒，而 `Allowance.Renewal` 会把
    早于重置的作废折进重置里——所以能和「流水读到了」的账号打平的是
    `runsOutAt`。没读到流水的窗口自己写 `nextBeijingMidnight() - 1000`。
  - **`每日积分` 永不 aside**，因为它的 share 是 magpie 唯一能用来排序的读数。
    0% 就是 0%，而那最后两点也还能花，所以分界是当天的最后一点，不是 magpie
    自己的 98%。
  - **`永久积分`** 是钱包，取 `available_points` 减掉当天那桶，而不是把具名的
    几桶加起来——厂商以后新增的桶默认永久，不会凭空消失。当天还有额度时它是
    `aside: true`，当天用完后才不 aside 地并列进来。

  这正是让选号行为正确的关键。被 aside 的窗口根本进不了 `allowanceOf`
  （`routing.go`：`if w.Aside || w.Text { continue }`），所以只要池子里还有任何
  一天的额度，参与排序的就只有日积分，钱包无法把某个账号往前拽；整个池子先把
  日积分花光。某天的额度用完后 share 停在 100，把该账号归进已用尽档
  （`tier`，`routes/strategies.go`）——排在所有当天还有额度的账号之后，无论它
  钱包里有多少——而 `Allowance.For` 取最大 share、`Allowance.Left` 取最小余额，
  两个窗口各算各的，所以 `usage` 排序下余额在这一档内决胜负。若反过来让日积分
  aside，该账号会读成一个「完全没有 share」的账号，而 `usage` 把这种排在「快
  用完」的账号**前面**——正好反了。空钱包不作为窗口：magpie 把单独的
  `balance: 0` 读成用尽，会把当天还在付钱的账号 bench 掉。

  拆分的数据源是厂商自己的分桶，所以 `daily_points` 缺席时即为旧读法：一个
  `Credits` 窗口跨所有未过期发放，或者余额当钱包。这样厂商回复里没带分桶（或
  中继把它剥掉）时，不会去猜一个拆分出来。

  **余额与流水怎么读，自 0.1.11 起是上游的**，整段照搬，只在它上面多加拆分
  （`queryUsage`，`packages/raccoon/index.mjs`）：
  - **余额接口会返 403**（plugins#520），厂商自己的网页也一样。上游 0.1.7 之前
    这个插件把失败读成「没有余额」——`Math.floor(Number(points?.available_points) || 0)`
    对任何输入都给出数字，所以 403 被读成 0 分，路由随即跳过该账号。现在同一个
    数字改从 `/api/web/office/v3/setting_info` 读，那是客户端打开时本来就要打的
    接口。余额读得到时不重复问。
  - **流水按收入问**（`?type=income`，plugins#223）：该接口一页最多 100 行，
    且忽略 `paging.offset`，忙账号最新几百行全是消费，窗口赖以构建的发放被挤出
    视野。厂商若拒绝这个过滤，退回原来的翻页读法。
  - **过了 `expire_at` 但余额里还在的发放倒着计回**（plugins#936）：已作废的
    发放按到期时间从新到旧累加，直到盖住余额。
  - **余额比所有列出的发放高一点点时仍出窗口**（plugins#1030）：在一成以内时，
    总额取该账号该发放集见过的最高余额（进程内 `topBalance`），花掉的就是它此后
    下降的差额。
  - **`entitlement_info` 也返 403**，所以读不到的计划留空不说，而不是读成 Free。

  测试：`bun test packages/raccoon`（137 条、465 个断言，四个文件：按厂商分桶
  拆出日 share 与永久钱包、当天还有额度时钱包 aside 而用完时参与、空钱包不
  生成窗口、没有 `daily_points` 时走旧的单窗口读法，以及上面四种读法）与
  `bun scripts/check.mjs`（每个包 ✓）。
- **`loomy` 的密码登录与自动续登**：Loomy 没有 refresh token，session 只有
  14 天，唯一能续期的凭据是账号密码，所以本 fork 加了第三种登录方式
  「账号密码登录（Password sign-in）」，并用它让密码账号无人值守地活下去。
  手机号与密码作为 prompt 输入，`node:crypto` 把密码封进 `getPuKey` 当场
  下发的 RSA 公钥（PKCS#1 v1.5，不引入依赖），`byPwd` 换回 session
  （`rcode` 是服务端 nonce 不是验证码，因此全程可自动化，也才可续期；公钥
  base64 缺 padding、以及 SPKI 与裸 PKCS#1 两种 DER 都兼容）。凭据以
  `{"loginid","password"}` 存进签入记录的 `refresh` 字段（magpie 把 oauth
  账号的 `refresh` 当作 secret，`zcode`/`mimo` 也把多段凭据放这里），落在
  `plugin-auth.json`（权限 600），**明文，不是加密保险库**——与浏览器保存
  密码同一级别的信任模型；短信与粘贴 session 的账号没有密码，行为不变。
  续登走两条路：magpie 在到期前 3 天调 `auth.refresh`（对齐 `loomy2api` 的
  `session_renew_before_days` 默认值）且**失败必须 throw**（否则宿主不会记
  `RENEW_RETRY` 冷却，会在每个钩子上重试同一个必败的调用）；OpenCode 不调
  这个钩子，所以 loader 的 `fetch`、`usage`、`checkin` 自己在 401/403 时
  重登一次并重发，响应带 `X-Magpie-Sign-In: renewed`。厂商明确拒绝（HTTP
  200 + 非 `000000`）才标记登出（`expired`），网络错误与 5xx 只 `kept`。
  代码全在 `packages/loomy/renew.mjs`，`index.mjs` 只动四处（import、
  `loomyRenewal()`、`return extendLoomy(renewal.extend({`、收尾 `}))`），
  `extend()` 自己挂 `refreshLead`/`refresh` 并包住 `loader`/`usage`/`checkin`，
  所以上游重写这些钩子时会被包住而不是丢失——文件拆分方式与
  `packages/workbuddy/codebuddy.mjs` 一致。另一个 fork 独有文件是
  `packages/loomy/extras.mjs`：Loomy 客户端会自己向网关声明八个新手任务已完成
  并因此拿到积分，本 fork 在登录后的首次签到里照发同样的八条
  `POST /api/v1/onboarding/tasks/complete`（body 只有一个 `{"key": …}`，合计
  10000 分），串行、按客户端顺序、每个账号只发一次；已领过哪些 key 记在
  `$XDG_CONFIG_HOME/magpie/loomy-onboarding.json`（或 `LOOMY_ONBOARDING_LEDGER`），
  按账号 id 分键，权限 600；`LOOMY_ONBOARDING=0` 可整体关闭，签到本身没领到
  的那次不发礼包。同一个文件还加了客户端每次请求都带的 `traceparent` 与
  `loomy-version`。`package.json` 的 `files` 加了 `renew.mjs` 与
  `extras.mjs`。
- **`loomy` 的请求头按客户端重建**：`packages/loomy/headers.mjs`。这不是
  装饰——插件与桌面客户端打的是同一个网关，请求长得不一样就分得出来。证据是
  客户端自己的流量：应用内置了 LLM 调试代理（`electron/llm/llm-debug-proxy.js`，
  `LOOMY_LLM_DEBUG_PROXY=1` 打开），把每次对话请求原样录下来，录稿在
  `.sandbox/loomy-captures/real-windows*/`，同时对照了从 `app.asar` 解出的源码。
  确认不了的取值宁可不写，也不编。在 magpie 里这一切是一个开关（`auth.options`，
  默认关闭，Loomy › Edit › **Plugin options**，在模型列表下面）：
  `request_shape_client_0_9_39` 打开即按客户端 0.9.39 的形状发送，关闭即按上游
  的形状发送；下一笔请求就生效，不重启。在 OpenCode 里没有开关，请求保持客户端
  形状（`packages/loomy/extras.mjs` 的 `shapeOf` 把"没有 `input.magpie`"读作开启）。
  开关不管密码登录与它的续期（`renew.mjs`），也不管新手任务账本——那些是账号的
  生命，不是请求的形状。
  抓包定下来的几件事：**认证是按面分的**——聊天面只有 `Authorization: Bearer`、
  **不发** `token`；目录、两个积分路径与 onboarding 只有 `token`、不发
  `Authorization`；画图面两个都发（插件原先处处都发）；`Content-Type` 是裸的
  `application/json`，**不带** charset（客户端 body 里全是中文、厂商照样回 200，
  原来那句「不带 charset 上游按 GBK 解码」的注释是错的）；`Accept` 分路径
  （聊天 `*/*`，那是 opencode 经 `@ai-sdk/openai-compatible` 发的；目录与画图
  `application/json`）；归属头确实存在——`chatid`（按会话固定的 UUIDv4）、
  `msgid`/`turnid`（同一个值，按请求）、`invokeorigin`、`x-loomy-request-purpose`、
  `x-session-affinity`。magpie 把会话以 `X-Magpie-Session` 交给插件，所以
  `chatid` 由它派生：同一会话固定，且形态像客户端的，而不是 magpie 的
  `magpie-<sha256>`；`x-session-affinity` 只在入参本身够格时才原样发——插件管不了
  谁调它，magpie 把 agent 报的会话原样转来（`internal/gateway/gateway.go` 的
  `sessionOf`，认九个头名），所以入参可能是 opencode 的 `ses_…`、Claude Code 的
  `cc-…`、一个裸 uuid，或者干脆没有。8 份真机请求全都是 `ses_` + 12 位十六进制 +
  14 位 base62，正好 30 字符，这是 opencode 自己的排布（magpie 在
  `internal/provider/opencode_client.go` 里按同一套造，并用「低 12 位是个很小的
  计数器」来判真）。所以这个形状原样发，别的形状一律派生成这个形状再发：原样透传
  等于自报调用方是谁（`cc-…` 是任何 Loomy 客户端都不会发的东西），而且非 ASCII 的
  值会让 `new Headers()` 直接抛错，请求在本地就死成 502，根本没发出去（实测）。
  这条不需要反向映射：厂商一个会话 id 都不回（响应头只有 `server`/`date`/
  `content-type`/`transfer-encoding`/`connection`/`cache-control`，SSE 里的 id 是
  它自己的 `cht…@dx…`），客户端 bundle 里也根本没有 `x-session-affinity` 这个串——
  它只发不读；UA 有两个——网关面走 opencode
  （`opencode/1.14.22 ai-sdk/provider-utils/4.0.23 runtime/bun/1.3.13`），
  账号域走 axios（`axios/1.21.0`），而 magpie 用不带 UA 参数的 bun 跑插件，
  不写就会自报 `Bun/1.4.2`。有两处故意与客户端不同、并写在设置处：purpose 恒为
  `chat.message`（插件分不出聊天/起标题/抽记忆，客户端有 17 个值：`chat.message`、
  `chat.title`、`pet.comment`、`pet.reward`、`kb.vision`、`kb.audio`、`kb.summary`、
  `kb.embed`、`search.web`、`image.generate`、`assistant.completion`、
  `assistant.asr-correct`、`memory.extract`、`memory.recall`、`memory.dream`、
  `skill.evolution`、`skill.curator`——这 17 个记在这里而不是写成代码里的集合，
  因为插件没有任何一处能择优），UA 是写死的
  字面量而非探测出来的（magpie 不告诉插件它跑在哪个 opencode 版本下）；
  `LOOMY_CLIENT_UA` / `LOOMY_ACCOUNT_UA` 可覆盖。同一批抓包还否掉了一处 body
  改写：插件原先把**所有** DeepSeek 的图片段改写成
  `<image_base64>…</image_base64>` 文本标记，而现在的模型收到的就是普通
  `image_url`、能看图（实测 4 段、厂商 200、模型完整描述了截图）。本 fork 起初
  把这个改写整个删掉；上游只对老的那条线保留，现在用的是上游的范围
  （plugins#811、plugins#1139）：`deepseek-v4-flash` 与 `deepseek-v4-flash-0731`
  仍转标记，`DeepSeek-V4.1-Flash` 与 `deepseek-v4-flash-1017` 保持原样。判定在
  `prefersTagFormat`（`packages/loomy/index.mjs`）。
  有一件后果要说清：`packages/loomy/README.md` 保持上游原样，所以它「聊天」那条
  仍然写着旧形态——「请求头必须带 `charset=utf-8`（上游对无 charset 的 body 按
  GBK 解码）」和「DeepSeek 系模型的图片转 `<image_base64>` 标记」。前者不成立，
  后者只对老的那条线成立。本文件第 4 行的规矩就是让它保持原样，更正写在这里
  而不是那里。
  这里还要说清一件它**没有**证明的事：`packages/loomy/fake.mjs` 现在强制上述
  按面分发，所以插件若退回「处处都发两个头」测试会红。但测试全绿的含义是
  **插件与抓包一致**，不是**网关要求如此**——客户端证明了新形态被接受，
  没有任何东西证明旧形态会被拒。后者只能靠真机实跑。

  另有三份公开移植（`xxhhlk`、`Patrick130306`、`xingluoyuankong`，后两者共用
  同一份 `build_model_headers`）可作交叉参照。它们能做的是复核**字段名**，
  不能复核**客户端行为**：它们都是网关，目标是让上游**接受**请求，所以发的头是
  被接受的集合的并集，而不是客户端真正发的子集。与抓包冲突的地方以抓包为准：

  | 它们发 | 0.9.39 客户端发 |
  |---|---|
  | `Authorization` **和** `token`（「session 模式双写」） | 只有 `Authorization`（8 份抓包里 `token` 出现 0 次） |
  | `Accept: application/json` | `*/*` |
  | 完全不发自己的 `User-Agent`（stdlib `http.client`，或 httpx 的 `python-httpx/…`） | `opencode/1.14.22 ai-sdk/provider-utils/…` |
  | 除非调用方自己塞，否则不发 `ChatId`/`MsgId`/`TurnId`/`InvokeOrigin`/`X-Session-Affinity` | 五个全发 |

  第四份是 `Buddy2api`（七个渠道的网关，不是 `loomy2api` 的分支），值得单说：
  它是四份里唯一自己写 `X-Loomy-Request-Purpose` 而不是转发的，但面的划分和
  另外三家错得一样——一个 `model_headers()` 同时服务 chat、`/models` 和
  `/points/records`，`Accept` 一律 `application/json`，读积分那一路也照样挂
  `purpose="chat.message"`。它还自己发明了每账号设备号（`devid = "web-<16 hex>"`，
  客户端的 `_makeBase()` 发的是常量 `"web"`），完全不做短信登录（只有密码），
  也没有 `/points/first-login`——它的「领取」只是把 `dailyBalance` 读回来说
  `already_claimed`。它独立印证了两件事：本插件从 `.env.prod` 里解出的同一对
  AK/SK，以及同样的九行待签串、同样的顺序。它自己的测试也是模拟上游
  （「上游与登录均使用模拟响应，未调用真实账号」），所以同样不是实跑证据。

  它们那 17 个 purpose、`traceparent` 与 `loomy-version` 的形态与我们一致，属于互相印证。
  有两条它们的说法是错的，已按抓包否掉而不是照抄：`/models` 声明
  `reasoning_efforts`（该字段在 231 MB 的 `app.asar` 里 0 命中，同一搜索下
  `useSessionAuth` 有 31 命中，客户端的选择器是固定的 low/medium/high、默认
  medium）；以及「`reasoning_effort` 无效、只有 `/no_think` 前缀有效」（客户端
  发的就是 `reasoning_effort`，`/no_think` 在客户端里 0 命中）。
  但它们指出的一个字段名确实是我的错：目录里输出上限叫 `max_output_tokens`，
  客户端的映射按 `limit.output → max_output_tokens → max_completion_tokens` 读，
  而插件读的是目录里从不出现的 `max_tokens`，因此线上发现的模型**输出上限一直
  是空的**，只有 `STATIC_MODELS` 里写死的数字会显示。已修，并让 fake 改用目录
  真实的字段拼写。
- **`loomy` 两个钱包加起来算**：Loomy 报两个余额，性质不同——每日赠送 5000
  分，厂商在当天首次登录时刷新，过了北京零点作废；永久积分每个号不一样、
  永不过期。厂商先扣每日、用完才动永久，所以本该是每日决定谁应答。
  上游 0.1.6 的做法是把两个余额加成一个窗口交给路由，本 fork 现在也用它
  （`totalOf`，`packages/loomy/index.mjs`），自己原先那套「日窗不 aside、
  钱包 aside」的方案已经删掉：
  - **`积分合计`** 是路由唯一读的窗口：份额是「已花 / 已花+剩余」，按北京午夜
    重置（`resetsAt`、`span`）；当天还有额度时同时说明午夜会丢掉什么
    （`runsOutAt`、`runsOut`）。两个钱包都空了才算这个号用完——这正是要点：
    当日花光不再把一个还有永久积分的号按掉（gocccy0 on X）。
  - **两个钱包都是 `aside: true`**，并列在它旁边，所以没有别的窗口承载份额，
    `Allowance.For` 只会看到一个窗口。
  - **日钱包的 `used` 是份额、`amount` 是已花数**（plugins#889）：原来把计数
    当份额、把剩余当已花，上限 800 会读成 800%，已花数则被拿去和上限比。
    上游 0.1.5 把同样两个字段按同样方式修了，所以本 fork 这条改动现在已经
    是上游的了。
  - **没有 limit/remaining 这对数字时，日钱包是金额而不是份额**——编一个上限
    永远读成满格。

  `display` 是 `${left} credits left`，也就是卡片上那个数字，正好是
  m02926 要的「显示剩余多少即可」，同样来自上游的 `totalOf`。

  测试：`bun test packages/loomy`（103 条、373 个断言）：合计承载而两个钱包
  都让开、当日花光但还有永久积分不算用完、新的一天读成 0% 而空的一天读成
  100%、余额高于所有发放时花掉的算作已用、回复里没有那对数字时是只有金额没有
  上限。

  **列表里的模型能做什么**：models hook 和 config hook 的读法不一样。magpie
  宿主会把 **config** 模型的 `reasoning`、`tool_call`、`modalities` 转成它读的
  形状（`capabilities.reasoning`、`.toolcall`、`.input.image`），而 **models
  hook** 返回的模型是原样通过的（`host.js` 的 `rowOf`）。Loomy 的 hook 发的是
  config 拼写，于是所有 models.dev 不认识的模型——包括
  `deepseek-v4-flash-1017`——都以纯文本交给 agent：没有图片、没有推理、没有
  工具调用。上游 0.1.8 修了这个（#1141），本 fork 跟随（`listedModel`，
  `packages/loomy/index.mjs`）：厂商的 `capabilities` 以运行时形状覆盖已知的
  值，厂商没提到的字段保留原值，而不是变成 false。
- **`codearts` 的 IDE agent 内核请求形状**：CodeArts IDE 的模型请求不是它的
  JavaScript 发的，是 `resources/bin/agent-kernel.exe` 这个 agent 内核发的，
  它在这些点上与插件自称的方式不同：思考用 `enable_thinking` 布尔（外加
  `tool_stream` 布尔）而不是 `thinking: {type}` 对象；会话只写在
  `x-ot-session-id` 里，不带 `Chat-Id` 与 `Session-Id`；`x-ot-parent-session-id`
  填的是会话 id 本身而不是空串；签名的头集合只有
  `host;x-sdk-date;x-security-token`——没有 `x-sdk-content-sha256`，也
  **不签 `content-type`**（虽然照发）；带
  `stream_options: {include_usage: true}` 让网关计数；STS token 除
  `x-security-token` 外再用 `x-auth-token` 发一遍；另有一组身份头
  （`plugin-name`/`plugin-version`/`ide-name`/`ide-version` 全是
  `codearts_space`+`0.2.9`、`x-ot-client-type: desktop`、
  `x-ot-client-version`、`traceid`、`client-ip`、`user-msg-id`、
  `created-time`、`model-id`、`model-name`）；签到的 `channel` 用 `DESKTOP`
  而不是 `IDE`；聊天前后各发一次
  `PUT /snap-manager/v1/chat-session/heartbeat?status=busy|idle`（空体、同样
  那三个签名头）。trace 头的形状也不同：内核发
  `x-snap-traceid: <uuid>_<主机后缀>` 并把同一个 trace 再写成 `traceid`，
  上游只发裸十六进制。别的都不变：同一个 host、同一套 `SDK-HMAC-SHA256` 签名、
  免费池模型仍然带参与签名的 `maas_type`。心跳刻意做得很小，且全程尽力而为：
  失败不影响调用方看到的东西，`idle` 那一次不等待。开关是
  `request_shape_ide_0_2_9`，声明在
  `packages/codearts/extras.mjs`；`index.mjs` 只碰几处标好的位置——一处
  import、各处 `shapeOn()` 门、底部一句 `return extendCodeArts(`——所以跟上游
  的 `index.mjs` 永远不必把新代码合并过去。`auth.methods` 是 getter（它回答这台机器有哪几种
  登录方式），所以包装时用 `keepGetters` 原样搬过去，而不是展开时把它求值、
  冻成一个答案。开关唯一够不到的地方是签名函数的其它调用者：IAM 取手机号、
  opengw 领免费额度、并发队列查询——那是插件自己账号的路径，不是内核的，所以
  它们无论开关如何都照旧带 `x-sdk-content-sha256`、照旧签 `content-type`、
  用上游的签名。签名函数把这两件事做成参数（`omitContentHash`、
  `omitContentType`），只有聊天这条传输把开关的答案传进去。

  **`user-agent` 不在上面这八处里，也不在开关后面。** 上游 0.3.32
  （e7062b3d）查出来：华为云的 WAF 对 `user-agent: magpie/<version>` 直接回
  `403 {"error_code":"TM.00000001","error_msg":"网络繁忙，请稍后重试"}`，而不发
  UA、`curl/…`、`codearts-agent/26.9.902` 都过得去——`magpie provider test` 也
  过得去，因为那条路根本不发 UA。所以现在每一笔对话都带 agent 内核自己的 UA：

  ```js
  headers.set("lang", "en")
  headers.set("user-agent", CHAT_USER_AGENT)   // ai-sdk/provider-utils/4.0.21 runtime/bun/1.4.4
  ```

  它刻意放在 `shapeOn()` 块**外面**：WAF 拒的是那个**前缀**，跟这笔请求要走哪种
  形状毫无关系。UA 不在签名集合里，所以上游把它放在签名之后设。IDE 自己那组
  `plugin-version: 0.2.9` 之类的身份头保持原样——那是扩展的自称，UA 是 JS 栈的
  自称，两者读的不是同一件东西。合并之前本 fork 一个 UA 都没有，于是每一笔对话
  都是以 `magpie/<version>` 发出去的（`internal/gateway/gateway.go` 的
  `req.Header.Set("User-Agent", userAgentFor(p, ua))`：插件账号 `Account != nil`，
  `PassesUserAgent()` 为假，`userAgentFor` 返回 `magpie/` + `Version`），再经
  `pluginFetch` 与 `host.js` 原样带到插件里——这就是为什么 `provider test` 说账号
  好好的、CodeArts 那边却回 403。

  **`403` 不等于登录态没了，除非回执自己这么说。** 同一个 0.3.32 还教会插件：
  `TM.00000001` 是 WAF 在说话，不是账号。`gatewayRefusedResponse` 把它答成
  `503` 加 `X-Magpie-Sign-In: kept`，magpie 因此留着账号而不是标成「登录已失效」。
  上游 0.3.30 对 `InferHub.ModelArts.81011.403` 做了同样的事——内容审核被拒变成
  `content_filter` 的 `400`，组里换下一个成员，不是让账号休息。这两条本 fork 在
  合并前都没有，它的 `withSignInMark` 把**每一个** `401`/`403` 都标成 expired。

  开关不管：模型列表的能力声明、积分窗口、签到、续期——那些是读厂商说了什么，
  不是请求的形状。特别地，`packages/codearts/index.mjs` 只对实测收图的五个 id
  声明图片（`MULTIMODAL` 在 `:382`、`isMultimodal` 在 `:389`），其余一律当纯文本
  （`TEXT_ONLY` 在 `:381`，`image: false` 明写而不是省略，省略 magpie 会读成
  「未知」）——那是内核自己的 `multimodalModels` 清单，2026-11-23 实测。`-vl`
  的 id 刻意不进那一行（`parseModelInfo`，`:2776`：它们只收图，发普通对话会被
  拒）。这是上游 0.3.25 带进来的，不在这个开关下面。验证：`node --test
  packages/codearts/index.test.mjs`（244 条全绿）与 `node --test
  packages/codearts/extras.test.mjs`（另有 20 条，专门打开开关看哪些东西动了）
  —— 测试里拿到的插件没有 `magpie`，开关即关闭，上游写下的每条断言照样成立：
  `thinking` 请求体、签名头集合、一个账号一个 `Chat-Id`、以及那条在 400 时把
  thinking 字段删掉的重试。
- **`officeace` 的领取少签一个头、目录被拒不再等于登出**：`officeace` 是
  `codearts` 这个包里的第二个提供商，有自己的卡片和开关
  `request_shape_officeace_1_8_1`。它改两件事：每日领取不再签名、也不再发
  `x-subscription-type`；模型目录被拒不再被读成登出。客户端读的时候签它
  （`GET /v1/subscription` →
  `SignedHeaders=host;x-project-id;x-sdk-date;x-security-token;x-subscription-type`），
  领取的时候不签
  （`POST /v1/subscription/bonus/claim` →
  `content-type;host;x-project-id;x-sdk-date;x-security-token`，压根没有这个头）。
  上游两边都签。领取的其它部分本来就对、保持原样：路径、方法、空体、从回执的
  `bonus_skus` 读积分。读侧两种形状都保留这个头。
  **第二件事改的是一句提示，不是一个请求。** 上游的 `provider.models` 钩子把
  模型目录的 401 读成登录态已死，抛 `signIn: "expired"`，于是卡片在第一次画
  模型列表时就说"登录已失效，请重新登录"——也就是刚登录完的那一刻，最不可能
  成立的时候。可那个目录用的不是登录凭据：它带的是
  `Basic base64(appKey:appSecret)`，一对由登录态经权限校验**派生**出来、缓存
  六小时的密钥。这对密钥被拒，说明派生物过期或根本没换到，账号本身还登着。
  上游没有回头的路，因为自愈那条路只在密钥**缺失**时才走，陈旧的就当好的用。
  上游 #1246（`codearts` 0.3.26）接受了这个读法，0.3.33 合并把它带了进来：
  记一条日志、把卡片自己的表交回去、登录态留着。这现在是**底线**，开关只管
  「这个问题问得多勤」——见下一节。自愈那条路本身还在，而且是上游自己的：
  从没换到的密钥仍会重铸一次（`withOfficeAceMaas`，`packages/codearts/index.mjs:5622`
  在模型列表里、`:5826` 在登录态 loader 里），聊天被拒则续期重试一次
  （`officeAceChatFetch`，`:5236`）。本 fork 不再做的是：把**陈旧**的密钥当成
  值得在每次列目录时重跑一遍 CLAW——那是冷却的事。它现在只比上游多**一处**门：
  `signOfficeAceV11` 里 `shapeOn("officeace")`（`:4682`，领取不签
  `x-subscription-type`），加上底部一句 `return extendOfficeAce(`（`:5944`）和
  一处 import。models 钩子那道门已经**没了**，因为冷却取代了它：开关开还是关，
  本 fork 对目录给出的是同一个答复。
  **两个开关互不影响**：`WIRE_SWITCHES` 里每一项都写明自己属于哪个提供商，
  因为 magpie 是按 `option(provider, key)` 问的、而两张卡片在同一个包里——
  不绑提供商的列表会让任意一张卡片的开关打开另一张的请求；`shapeOn()` 也
  按提供商分键。
- **`codearts` 与 `officeace` 的总积分带上剩余额**：两家各只有一个窗口参与
  路由——本包的 `总积分` 与 OfficeAce 的（同名），其余桶全是 `aside`
  明细——而这两个窗口原先都不带 `balance`，所以份额打平时 magpie 手里没有
  任何东西可以把同一个 provider 的两个账号排出先后。`raccoon` 自日积分拆分
  起就带（`每日积分` 的两种读法都带），magpie 在 `byLeft` 里读它：同一个
  provider 同一个单位内，剩得多的排前面。
  两个窗口现在都带上了（`creditWindow` 与 `fetchOfficeAceUsage` 里的汇总，
  都在 `packages/codearts/index.mjs`）。其余一概不动：份额、金额、`display`、
  `aside` 标记全是上游的。
  一件上游在本 fork 写下这段之后才改的事：OfficeAce 的窗口名原先是跟着读数走的
  （`总积分 · 剩 3800`），0.3.29 把它改掉了（`OA_TOTAL_WINDOW` 在 `:4941`、
  `nameOfficeAceBuckets` 在 `:4951`）。原因是 magpie 按名字对窗口做键、全账号
  那条横幅又是把一个名字跨账号加起来——名字里带金额，两个账号看起来就像两个不同
  的窗口。现在名字是固定的，金额放在 `display` 里，本 fork 的 `balance` 就在它
  旁边。同名的桶（每一天的 `每日签到有礼`、同一个套餐的两个月）按北京到期日区分
  （`· YYYY-MM-DD 到期`），再按厂商列表里的次序加 `#2`、`#3`。
  - **余额为 0 不带**，与 raccoon 一样。`Allowance.Left` 取的是该模型各窗口
    balance 的**最小**值，而 `allowanceOf` 把 balance 0 读成
    `used = max(used, 100)`——一个已经归零的总积分窗口既会把账号的 `Left`
    拖到零，又会自己把账号判成已用尽，而它的份额本来就说了这件事。
  - **只在同一个 provider 内排序**。`byLeft` 把每个单位自己的座位排在它们
    原本占的位置上，两种单位之间仍按 `before` 的顺序，所以一个组里各 provider
    的账号不会按“谁剩得多”排——这些数额本来就不可比（CodeArts 的积分不是
    OfficeAce 的积分，两者也不换算）。
  - **卡片先读余额**。magpie 的 `quotaText` 先看 balance 再看份额（`app.js`：
    `if (w.balance != null) return t("{n} left", ...)`），所以这两行现在说
    “还剩 3800 credits”，而不是“200 / 4600 credits · 已用 4.3%”；`quotaNoShare`
    把带 balance 的窗口当成没有份额、因而不画进度条。计数仍在 tooltip 的
    `amount`/`limit` 里，到期那一行（`runsOutText`）不受影响。
  **它做不到的事**：让月度池压过日更池。`pace` 下 codearts 三个账号仍是
  0.14 点/小时，而 raccoon 是 0.85–1.06——4700 分摊在 700 小时上就是比 400 分
  摊在 22 小时上小。余额只在同一个 provider 内部破平手。按“先花最快过期的”
  排三个 provider 是路由的事，不是窗口字段的事：Smart 的第一个比较键是
  `Seat.Soon`，而 `Allowance.Renewal` 在 `runsOutAt` 早于续期时会拿它顶替，
  两个窗口本来就都写了 `runsOutAt`。
  验证：`node --test packages/codearts/index.test.mjs`（244 条：总积分带余额、
  用尽时不带、以及 OfficeAce 全部过期时仍保留 `used: 100` 且不带余额）。
- **`trae` 的客户端把会话写两遍**：Trae CN 的客户端把会话 id 同时写进
  `session_id` 与 `conversation_id`，并用 `access_type`（恒为 `0`）说明请求
  怎么到达模型；上游插件只写 `session_id`。开关
  `request_shape_client_0_1_69` 的全部内容就是这一件事：打开后 `chatBody` 补上
  `conversation_id` 与 `access_type`，两个名字装同一个 id —— 一段对话被说了
  两遍，不是两段。它是一处 `shapeOn()` 门、底部一句 `return extendTrae(` 和
  一处 import；开关本身在 `packages/trae/extras.mjs`。`session_id` 本来就来自
  `conversationID()`（账号 + 会话，过一层自己的盐再哈希），所以"客户端会发
  哪个 id"不是问题，有问题的只是"要不要写第二遍"。另有两件本 fork 改了、但
  **不在开关后面**，因为它们是账号的生命而不是请求的形状：**会话盐必须跨进程
  存活** —— `conversationID()` 用一个盐把账号与会话哈希成会话 id，盐取自
  `MAGPIE_TRAE_SESSION_SALT` 或 `~/.config/magpie/trae-session-salt`，文件不
  存在就生成并落盘；容器里没有持久卷，重建后盐是新的，同一段对话每次都到
  Trae 那里变成新的，表现为用量明细里一次对话被拆成多条，所以要设这个变量或
  挂这个目录。**没有客户端就不读客户端** —— 插件里有三处读本机 Trae 客户端
  （`storage.json` 里的登录态、签到用的设备号、以及配套的机器信息），文件不在
  就整段跳过，签到退回派生的设备号，所以没有客户端的环境照常工作；它做不到的
  是自称一台它量不到的机器，派生号是诚实的退路，Trae 认不认它另说。另外
  `deepseek-v4.1-flash-max` 这个 id 是插件自己造出来的，不是厂商列出的：
  models hook 在厂商条目带 `__max` 明细时于基础 id 旁边多给一行，发给它的
  对话会被改回基础 id，并用 `max_tokens` 与
  `user_message_context.model_info.prompt_max_tokens` 承载窗口。客户端那边是
  `max_mode`/`is_max_default` 一对标志；Trae 是否要求显式说出其中之一，这里
  没有确立，留作未决问题而不是猜一个。验证：`node --test
  packages/trae/extras.test.mjs`（6 条）。包里其余测试 `import "bun:test"`，在
  这个只有 node 的 checkout 里跑不起来；它们本来也不受影响 —— 开关关闭（测试
  里拿到的插件就是这个状态）时 `chatBody` 发的与改动之前逐字相同。
