// The fork's own piece: the request-shape switch.
//
// Kept apart (like raccoon's and loomy's extras.mjs) so that merging upstream's
// index.mjs has to keep only a handful of marked call sites — this import, the
// three gates inside it, and the wrap at the bottom — and not this file. Nothing
// here runs unless index.mjs asks for it.

// ── the switches ───────────────────────────────────────────────────────────
//
// The package has two providers with a card each, so it has two switches:
//
//   request_shape_ide_0_2_9       (codearts)  chats
//   request_shape_officeace_1_8_1 (officeace) the daily claim's signature
//
// `codearts`, off (default) → on: what upstream's plugin sends → what the agent
// kernel inside the CodeArts IDE (0.2.9) sends. The two differ in six places,
// all of them readings of the same account on the same host:
//
//   * the thinking is asked for with the kernel's two booleans
//     (`enable_thinking`, `tool_stream`) rather than a `thinking` object;
//   * no `Chat-Id`/`Session-Id` travel with the request (the kernel names its
//     session in `x-ot-session-id` alone);
//   * the signed set carries no `x-sdk-content-sha256`;
//   * `stream_options` asks the gateway to count the tokens;
//   * `x-ot-parent-session-id` repeats the session rather than being empty;
//   * `x-auth-token` carries the STS token a second time.
//
// `officeace`, off → on: the claim stops signing (and sending)
// `x-subscription-type` — the client signs that header on reads only.
//
// Off by default, the same shape as workbuddy's request_format_2108 and
// raccoon's request_shape_desktop_1_1_5, so a user of this fork meets one kind
// of switch in every plugin.
export const WIRE_SWITCH = "request_shape_ide_0_2_9"

// `officeace` is a provider of this package with a card of its own, so it gets a
// switch of its own rather than sharing `codearts`' — a user may want the
// kernel's chat shape on CodeArts while leaving OfficeAce exactly as upstream
// sends it, and one option cannot say that.
export const OA_WIRE_SWITCH = "request_shape_officeace_1_8_1"

// The shapes there are, newest first: the newest one on sends, since magpie
// hands a plugin nothing when a switch changes. A second shape to add later is
// one more entry here.
//
// Each entry names its provider: this package has two cards, and `option()` is
// asked `(provider, key)`, so an unbound list would let either card's switch
// turn the other's requests on.
export const WIRE_SWITCHES = [
  { provider: "codearts", key: WIRE_SWITCH },
  { provider: "officeace", key: OA_WIRE_SWITCH },
]

/**
 * Whether a request to `provider` goes out in the client's shape, as the switch
 * says now. `magpie` is what the host handed the plugin at load.
 */
export function wireOn(magpie, provider) {
  try {
    return WIRE_SWITCHES.some((f) => f.provider === provider && magpie?.option?.(provider, f.key) === true)
  } catch {
    return false
  }
}

/** The switch as the editor draws it. */
export const WIRE_OPTION = {
  key: WIRE_SWITCH,
  label: "Send as the CodeArts IDE 0.2.9 agent",
  description:
    "Sends chats the way the agent kernel inside the CodeArts IDE does — thinking as its two booleans, no Chat-Id or Session-Id, no content hash in the signature, and stream_options — not the way upstream sends them. Off sends upstream's request. Both sign in as the same account.",
  labels: {
    zh: "按 CodeArts IDE 0.2.9 的 agent 发送",
    "zh-TW": "以 CodeArts IDE 0.2.9 的 agent 送出",
    ja: "CodeArts IDE 0.2.9 の agent として送信",
    de: "Als CodeArts-IDE-0.2.9-Agent senden",
  },
  descriptions: {
    zh: "按 CodeArts IDE 里那个 agent 内核的请求形状发送 — 思考用它的两个布尔、不带 Chat-Id 与 Session-Id、签名里不含内容哈希、带 stream_options — 而不是上游的形状。关闭时按上游的形状发送。两者登录同一个账号。",
    "zh-TW": "以 CodeArts IDE 內那個 agent 內核的請求形狀送出 — 思考用它的兩個布林、不帶 Chat-Id 與 Session-Id、簽章裡不含內容雜湊、帶 stream_options — 而不是上游的形狀。關閉時以上游的形狀送出。兩者登入同一個帳號。",
    ja: "CodeArts IDE 内の agent カーネルの形式で送信します — 思考はその 2 つのブール値、Chat-Id と Session-Id なし、署名に content hash を含めない、stream_options。オフのときは上流の形式です。どちらも同じアカウントです。",
    de: "Sendet Chats im Format des Agent-Kernels der CodeArts IDE — Thinking als zwei Booleans, ohne Chat-Id und Session-Id, ohne Content-Hash in der Signatur, mit stream_options. Aus sendet das Upstream-Format. Beide nutzen dasselbe Konto.",
  },
}

// The OfficeAce card's switch, drawn beside the other one.
export const OA_WIRE_OPTION = {
  key: OA_WIRE_SWITCH,
  label: "Sign the daily claim the way OfficeAce 1.8.1 does",
  description:
    "Leaves x-subscription-type off the daily check-in claim, signed and sent, as the OfficeAce 1.8.1 client does — it signs that header on reads only. Off signs it as upstream does. Both claim the same account's points.",
  labels: {
    zh: "按 OfficeAce 1.8.1 的方式签署每日领取",
    "zh-TW": "以 OfficeAce 1.8.1 的方式簽署每日領取",
    ja: "OfficeAce 1.8.1 と同じ方法で毎日の受け取りに署名",
    de: "Den täglichen Anspruch wie OfficeAce 1.8.1 signieren",
  },
  descriptions: {
    zh: "每日领取签到时不再签名、也不再发送 x-subscription-type，与 OfficeAce 1.8.1 客户端一致 — 它只在读取侧签这个头。关闭时按上游签名。两者领取同一个账号的积分。",
    "zh-TW": "每日領取簽到時不再簽章、也不再送出 x-subscription-type，與 OfficeAce 1.8.1 用戶端一致 — 它只在讀取側簽這個標頭。關閉時按上游簽章。兩者領取同一個帳號的點數。",
    ja: "毎日の受け取り時に x-subscription-type を署名も送信もしません — OfficeAce 1.8.1 クライアントは読み取り側でのみこのヘッダーに署名します。オフのときは上流の署名です。どちらも同じアカウントのポイントを受け取ります。",
    de: "Signiert und sendet x-subscription-type beim täglichen Anspruch nicht mehr, wie der OfficeAce-1.8.1-Client, der diesen Header nur beim Lesen signiert. Aus signiert wie das Upstream. Beide holen die Punkte desselben Kontos.",
  },
}

// The switches are read at each request rather than caught once when the plugin
// loads: magpie hands its args over at load, and a user can change the options
// after. index.mjs registers the reading (extendCodeArts / extendOfficeAce
// below). With none — OpenCode, or a plugin a test built — no request goes out
// in the client's shape, so what upstream sends is what is sent.
//
// Keyed by provider: `codearts` and `officeace` are two cards, and one card's
// switch must not reach the other's requests.
const readers = new Map()

/** Register how one provider's switch is read. */
export function shapeReader(provider, fn) {
  if (typeof fn === "function") readers.set(provider, fn)
  else readers.delete(provider)
}

/** Whether a request to `provider` goes out in the client's shape. */
export function shapeOn(provider = "codearts") {
  const reader = readers.get(provider)
  if (!reader) return false
  try {
    return reader() === true
  } catch {
    return false
  }
}

// ── the catalog cooldown ───────────────────────────────────────────────────

// A refused model catalog is not a sign-in verdict (upstream's #1246), but the
// reading itself is still wasted work: magpie asks `provider.models` on every
// listing — the card, a provider re-list, the routes a chat picks by — and each
// answer costs the catalog plus a rates read, both against the vendor. Measured
// 2026-11-30/12-01 on one account: 1500 refused catalog reads and 1447 CLAW
// permission checks in 12 hours, from a re-list loop and nothing else.
//
// So a failure is remembered: with the same Basic pair still failing, the next
// listings answer from the table they already have, without opening a socket.
// The memory is keyed by account *and* by the pair, so a renewed pair — a new
// sign-in, a rotation — reads the catalog at once rather than waiting the
// cooldown out. A read that answers clears the entry.
//
// Two ladders, because the two failures are not the same thing. A refused pair
// (`401`/`403`) is answered by re-minting it, which takes a while: a minute,
// five, thirty. A vendor that cannot be reached — a 5xx, a timeout, a reset —
// usually comes back on its own, so its first wait is half a minute and the
// ladder is shorter. Sharing one counter would either send the flapping vendor
// to half an hour or let a refused pair keep hammering the permission check.
const OA_REFUSED_MS = [1 * 60 * 1000, 5 * 60 * 1000, 30 * 60 * 1000]
const OA_UNWELL_MS = [30 * 1000, 2 * 60 * 1000, 5 * 60 * 1000]
// A failure this long after the last one is a new episode, not a fourth strike:
// a pair refused today and again next week starts over at the first step.
const OA_COOLDOWN_RESET_MS = 30 * 60 * 1000
const oaRefused = new Map() // identity + "\0" + pair → { until, strikes }
const oaUnwell = new Map() // the same, for a vendor that did not answer

/**
 * One step of a ladder, as `{ wait, strikes }`, given what the key had before.
 * A record whose wait ran out long ago is a new episode and starts over.
 */
function step(ladder, before, now) {
  const fresh = !before || now - before.until > OA_COOLDOWN_RESET_MS
  const strikes = fresh ? 1 : before.strikes + 1
  return { strikes, wait: ladder[Math.min(strikes, ladder.length) - 1] }
}

/**
 * The catalog's refusal of this account's pair, as the cooldown remembers it.
 * A record past its wait is no longer a cooldown, but it is still what tells
 * the next refusal how many have come before it: deleting it here would start
 * every pair over at the first step and the escalation would never happen.
 */
export function catalogCooldown(identity, pair, now = Date.now()) {
  return live(oaRefused, identity, pair, now)
}

/** The vendor's silence about this account's pair, as the cooldown remembers it. */
export function unwellCooldown(identity, pair, now = Date.now()) {
  return live(oaUnwell, identity, pair, now)
}

function live(book, identity, pair, now) {
  const hit = book.get(`${identity ?? ""}\0${pair ?? ""}`)
  if (!hit || now >= hit.until) return null
  return hit
}

/** Remember a refusal of this pair: the cooldown grows with each one in a row. */
export function noteCatalogRefusal(identity, pair, now = Date.now()) {
  return note(oaRefused, OA_REFUSED_MS, identity, pair, now)
}

/** Remember a vendor that did not answer: its ladder is shorter and starts sooner. */
export function noteCatalogUnwell(identity, pair, now = Date.now()) {
  return note(oaUnwell, OA_UNWELL_MS, identity, pair, now)
}

function note(book, ladder, identity, pair, now) {
  const key = `${identity ?? ""}\0${pair ?? ""}`
  const { strikes, wait } = step(ladder, book.get(key), now)
  book.set(key, { until: now + wait, strikes })
  // An account's pairs are few, but a rotation adds one each time: drop the
  // ones that are long past rather than keep them for the process's life.
  if (book.size > 32) {
    for (const [k, v] of book) if (now - v.until > OA_COOLDOWN_RESET_MS) book.delete(k)
  }
  return wait
}

/** A catalog that answered: whatever was failing for this account is not any more. */
export function clearCatalogCooldown(identity, pair) {
  const key = `${identity ?? ""}\0${pair ?? ""}`
  oaRefused.delete(key)
  oaUnwell.delete(key)
}

// ── one read at a time ─────────────────────────────────────────────────────

// magpie asks `provider.models` for every row it draws, and a card being drawn,
// re-listed and re-read reaches the same hook dozens of times at once. Each of
// those used to be its own socket: measured 2026-12-01, sixty-four listings of
// one account all gave up at the same instant, three and a half milliseconds
// apart, because all sixty-four had waited out the same timeout side by side.
// One read per account and pair answers them all; the ones that arrive while it
// runs join it rather than start their own.
const oaReads = new Map() // identity + "\0" + pair → Promise

/** `run` once for this key, shared by every caller until it settles. */
export function oneCatalogRead(identity, pair, run) {
  const key = `${identity ?? ""}\0${pair ?? ""}`
  const had = oaReads.get(key)
  if (had) return had
  const p = Promise.resolve().then(run)
  // Cleared on success and on failure alike: a failed read is not cached as a
  // result, only shared while it runs.
  const done = () => { if (oaReads.get(key) === p) oaReads.delete(key) }
  p.then(done, done)
  oaReads.set(key, p)
  return p
}

/** Forget every account (tests, or a credential the process no longer holds). */
export function forgetCatalogCooldowns() {
  oaRefused.clear()
  oaUnwell.clear()
  oaReads.clear()
}

// ── the wrap ───────────────────────────────────────────────────────────────

// An accessor on auth (CodeArts' `methods`: it answers what is on this machine,
// read once per listing) has to survive the wrap — a spread would call it here
// and freeze one answer for good.
function keepGetters(from, to) {
  for (const key of Object.keys(from)) {
    const d = Object.getOwnPropertyDescriptor(from, key)
    if (d?.get) Object.defineProperty(to, key, d)
  }
  return to
}

/**
 * Wrap the CodeArts plugin: its card gets the switch, and the gates inside
 * index.mjs read `shapeOn()`.
 *
 * `deps.wire` is how the switch is read at a request; left out, the reader is
 * cleared and every request keeps upstream's shape.
 */
export function extendCodeArts(plugin, deps = {}) {
  if (!plugin?.auth) return plugin
  const auth = keepGetters(plugin.auth, { ...plugin.auth })
  const out = { ...plugin, auth }
  auth.options = [...(auth.options ?? []), WIRE_OPTION]
  shapeReader("codearts", deps.wire)
  return out
}

/**
 * Wrap the OfficeAce plugin the same way: its card gets its own switch, and the
 * claim's signature reads `shapeOn("officeace")`.
 */
export function extendOfficeAce(plugin, deps = {}) {
  if (!plugin?.auth) return plugin
  const auth = keepGetters(plugin.auth, { ...plugin.auth })
  const out = { ...plugin, auth }
  auth.options = [...(auth.options ?? []), OA_WIRE_OPTION]
  shapeReader("officeace", deps.wire)
  return out
}
