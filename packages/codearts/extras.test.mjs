// The fork's own piece: the request-shape switch. Run with: node --test
// packages/codearts/extras.test.mjs (bun test runs it too).
//
// Two things are checked here and nowhere else: that the switch is declared
// the way magpie draws an option, and that opening it moves the four points of
// the request that the IDE's agent kernel names differently — and nothing else.

import test from "node:test"
import assert from "node:assert/strict"

import { CodeArtsAuthPlugin, OfficeAceAuthPlugin, _internal as x, _officeace as oa } from "./index.mjs"
import { OA_WIRE_OPTION, OA_WIRE_SWITCH, WIRE_OPTION, WIRE_SWITCH, catalogCooldown, clearCatalogCooldown, forgetCatalogCooldowns, noteCatalogRefusal, noteCatalogUnwell, oneCatalogRead, shapeOn, shapeReader, unwellCooldown, wireOn } from "./extras.mjs"

// The switch is read at each request from a reader the wrap registers, so a
// test that opens it has to put it back or the next one inherits it.
const shape = (on, provider = "codearts") => shapeReader(provider, () => on)
const signOfficeAceV11 = (...args) => oa.signOfficeAceV11(...args)
// The catalog cooldown is a module-level memory keyed by account and pair: a
// test that starts from a refused one clears it first.
test.after(() => { shapeReader("codearts"); shapeReader("officeace"); forgetCatalogCooldowns() })

const magpie = (on) => ({ option: (provider, key) => on && provider === "officeace" && key === OA_WIRE_SWITCH })

/** An OfficeAce account record holding one Basic pair, as magpie stores it. */
function officeAceRecord(domain, modelAppKey, modelAppSecret) {
  const cred = {
    access_key_id: "AK", secret_access_key: "SK", security_token: "ST",
    expires_at: "2030-01-01T00:00:00Z", refresh_token: "h.e30.s",
    code_verifier: "CV", dpop_private_key_jwk: { kty: "EC" }, session_id: "SESS",
    model_app_key: modelAppKey, model_app_secret: modelAppSecret, domain_id: domain,
    oauth_client: "codearts-agent",
  }
  const record = {
    type: "oauth", refresh: cred.refresh_token,
    access: JSON.stringify(oa.officeAceCredentialRecord(cred)),
    expires: Date.now() + 3600e3, accountId: domain, uid: domain,
  }
  return { cred, record }
}

/** A fetcher whose catalog refuses the pair and whose every other host answers. */
function refusingCatalog(hits = []) {
  return async (url) => {
    hits.push(String(url))
    if (String(url).includes("/v2/models")) return new Response("denied", { status: 401 })
    return Response.json({})
  }
}

/** One listing of the OfficeAce card, with what the hook gave back or threw. */
async function drive({ on, record, fetcher, hits = [], now }) {
  const client = { auth: { set: async () => {}, get: async () => record }, app: { log() {} } }
  const plugin = await OfficeAceAuthPlugin({ client, magpie: magpie(on) }, { fetch: fetcher, ...(now ? { now } : {}) })
  try {
    return { models: await plugin.provider.models({ models: { static_a: {} } }, { auth: record }), hits }
  } catch (e) {
    return { error: e, hits }
  }
}

test("the switch is declared the way magpie draws an option", () => {
  const opt = WIRE_OPTION
  assert.equal(opt.key, WIRE_SWITCH)
  assert.notEqual(opt.default, true)
  // magpie truncates these silently (host.js's shown(v, 60) / shown(v, 300)):
  // a longer one loses its end with nothing to say so.
  assert.ok(opt.label.length <= 60, `label is ${opt.label.length}`)
  assert.ok(opt.description.length <= 300, `description is ${opt.description.length}`)
  for (const lang of ["zh", "zh-TW", "ja", "de"]) {
    assert.ok(opt.labels[lang], `${lang} label`)
    assert.ok(opt.descriptions[lang], `${lang} description`)
    assert.ok(opt.labels[lang].length <= 60, `${lang} label is ${opt.labels[lang].length}`)
    assert.ok(opt.descriptions[lang].length <= 300, `${lang} description is ${opt.descriptions[lang].length}`)
  }
})

test("wireOn reads magpie's option() for this provider's own key alone", () => {
  assert.equal(wireOn(undefined, "codearts"), false)
  assert.equal(wireOn({}, "codearts"), false)
  assert.equal(wireOn({ option: () => false }, "codearts"), false)
  assert.equal(wireOn({ option: (p, k) => p === "codearts" && k === WIRE_SWITCH }, "codearts"), true)
  // a switch of another provider's does not reach this one
  assert.equal(wireOn({ option: (p) => p === "officeace" }, "codearts"), false)
  assert.equal(wireOn({ option: (p) => p === "trae-cn" }, "codearts"), false)
  // nor does this package's other card's key: `option()` is asked
  // (provider, key), and both cards live here
  assert.equal(wireOn({ option: (p, k) => k === OA_WIRE_SWITCH }, "codearts"), false)
  assert.equal(wireOn({ option: (p, k) => k === WIRE_SWITCH }, "officeace"), false)
  assert.equal(wireOn({ option: (p, k) => k === OA_WIRE_SWITCH }, "officeace"), true)
  // a host that throws is a host that said no
  assert.equal(wireOn({ option: () => { throw new Error("no") } }, "codearts"), false)
})

test("no reader is off: OpenCode keeps upstream's shape", () => {
  shapeReader("codearts")
  assert.equal(shapeOn(), false)
  // and a reader that throws reads the same way
  shapeReader("codearts", () => { throw new Error("no") })
  assert.equal(shapeOn(), false)
})

test("the plugin's card carries the switch, and the sign-in methods survive the wrap", async () => {
  process.env.MAGPIE_CODEARTS_IDE_STATE = "/nonexistent/state.vscdb"
  const plugin = await CodeArtsAuthPlugin({ client: {} })
  assert.deepEqual(plugin.auth.options.map((o) => o.key), [WIRE_SWITCH])
  // `methods` is a getter on the auth the base returns: spread would have
  // called it and frozen one answer for good
  const methods = plugin.auth.methods
  assert.ok(Array.isArray(methods) && methods.length >= 1)
  assert.equal(typeof methods[0].authorize, "function")
  assert.equal(typeof plugin.auth.loader, "function")
  assert.equal(typeof plugin.auth.refresh, "function")
  assert.equal(typeof plugin.config, "function")
  assert.ok(plugin.provider)
})

test("thinking: the kernel's two booleans instead of the plugin's object", () => {
  const spec = (body) => {
    const out = x.prepareChatBody({ model: "deepseek-v4.1-flash", messages: [{ role: "user", content: "hi" }], ...body }, {})
    return out.body
  }
  shape(false)
  // upstream: one `thinking` object, injected when the caller said nothing
  assert.deepEqual(spec({}).thinking, { type: "enabled" })
  assert.deepEqual(spec({ reasoning_effort: "none" }).thinking, { type: "disabled" })
  assert.deepEqual(spec({ thinking: { type: "disabled" } }).thinking, { type: "disabled" })
  assert.equal(spec({}).enable_thinking, undefined)

  shape(true)
  const on = spec({})
  assert.equal(on.thinking, undefined)
  assert.equal(on.enable_thinking, true)
  assert.equal(on.tool_stream, true)
  assert.deepEqual(on.stream_options, { include_usage: true })
  // the caller's own object means the same thing, said the kernel's way
  assert.equal(spec({ thinking: { type: "disabled" } }).enable_thinking, false)
  assert.equal(spec({ thinking: { type: "enabled" } }).enable_thinking, true)
  // a level of "no thinking" is the same boolean
  assert.equal(spec({ reasoning_effort: "none" }).enable_thinking, false)
  // and the kernel says both things whatever the thinking is
  assert.equal(spec({ reasoning_effort: "none" }).tool_stream, true)
  shape(false)
})

test("the signed set carries no content hash when the kernel's shape is on", async () => {
  const ak = "AK", sk = "SK", token = "TOKEN"
  const url = "https://snap-access.cn-north-4.myhuaweicloud.com/api/v2/chat/completions"
  const body = new TextEncoder().encode("{}")
  const signedFor = async (omit) => {
    const map = await x.signRequestHuawei(ak, sk, token, "POST", url, body, undefined, undefined, omit)
    return map
  }
  // The signer takes it as an argument, not from the switch: the plugin's own
  // routes (IAM, opengw, the benefit claim) are not the kernel's and keep
  // their content hash whatever the switch says.
  const upstream = await signedFor(false)
  assert.ok(upstream.has("x-sdk-content-sha256"))
  assert.match(upstream.get("Authorization"), /x-sdk-content-sha256/)

  const kernel = await signedFor(true)
  // out of the headers *and* out of SignedHeaders: one without the other is a
  // signature the gateway refuses
  assert.equal(kernel.has("x-sdk-content-sha256"), false)
  assert.doesNotMatch(kernel.get("Authorization"), /x-sdk-content-sha256/)
  // everything else is signed the same way
  assert.match(kernel.get("Authorization"), /host;x-sdk-date;x-security-token/)
  assert.equal(kernel.get("x-security-token"), token)
  assert.equal(kernel.get("x-sdk-date"), upstream.get("x-sdk-date"))
  // the default is the upstream signature: a caller that says nothing is not
  // silently moved
  const byDefault = await signedFor(undefined)
  assert.ok(byDefault.has("x-sdk-content-sha256"))
})

test("OfficeAce carries its own switch, and the two do not reach each other", async () => {
  const plugin = await OfficeAceAuthPlugin({ client: {} })
  assert.deepEqual(plugin.auth.options.map((o) => o.key), [OA_WIRE_SWITCH])
  // the two providers are separate cards: one switch on, the other untouched
  shapeReader("codearts", () => true)
  assert.equal(shapeOn("codearts"), true)
  assert.equal(shapeOn("officeace"), false)
  shapeReader("officeace", () => true)
  assert.equal(shapeOn("codearts"), true)
  // and the switch has to fit what magpie draws
  const opt = OA_WIRE_OPTION
  assert.equal(opt.key, OA_WIRE_SWITCH)
  assert.notEqual(opt.default, true)
  assert.ok(opt.label.length <= 60, `label is ${opt.label.length}`)
  assert.ok(opt.description.length <= 300, `description is ${opt.description.length}`)
  for (const lang of ["zh", "zh-TW", "ja", "de"]) {
    assert.ok(opt.labels[lang], `${lang} label`)
    assert.ok(opt.descriptions[lang], `${lang} description`)
    assert.ok(opt.labels[lang].length <= 60, `${lang} label is ${opt.labels[lang].length}`)
    assert.ok(opt.descriptions[lang].length <= 300, `${lang} description is ${opt.descriptions[lang].length}`)
  }
})

test("the OfficeAce switch takes x-subscription-type off the claim's signature alone", () => {
  const cred = { access_key_id: "AK", secret_access_key: "SK", security_token: "TOKEN", project_id: "P" }
  const url = "https://officeace.example.com/v1/subscription/bonus/claim"
  const read = "https://officeace.example.com/v1/subscription"

  shape(false, "officeace")
  const offClaim = signOfficeAceV11(url, cred, "POST", undefined)
  assert.ok(offClaim["x-subscription-type"], "upstream signs it on POST")
  assert.match(offClaim.Authorization, /x-subscription-type/)

  shape(true, "officeace")
  const onClaim = signOfficeAceV11(url, cred, "POST", undefined)
  assert.equal(onClaim["x-subscription-type"], undefined)
  assert.doesNotMatch(onClaim.Authorization, /x-subscription-type/)
  assert.match(onClaim.Authorization, /content-type;host;x-project-id;x-sdk-date;x-security-token/)

  // the read side keeps it either way
  for (const on of [true, false]) {
    shape(on, "officeace")
    const got = signOfficeAceV11(read, cred, "GET", undefined)
    assert.equal(got["x-subscription-type"], "v2", `GET with switch ${String(on)}`)
    assert.match(got.Authorization, /x-subscription-type/)
  }
})

test("a refused catalog never says the sign-in ended, with the switch either way", async () => {
  // The catalog is signed with the MaaS Basic pair, which is derived from the
  // sign-in rather than being it, so its 401 says the pair is stale — not that
  // the account is signed out. Upstream learned this too (#1246): both shapes
  // now answer the provider's own table with the card still signed in. What
  // this fork adds is that the refused pair is remembered, below.
  for (const on of [false, true]) {
    forgetCatalogCooldowns()
    const { record } = officeAceRecord("DOM1", "OLDK", "OLDS")
    const { models, error } = await drive({ on, record, fetcher: refusingCatalog() })
    assert.equal(error, undefined, `switch ${String(on)}`)
    assert.deepEqual(Object.keys(models).sort(), ["static_a"], `switch ${String(on)}`)
    assert.equal(models[Symbol.for("magpie.fellBack")], true, `switch ${String(on)}`)
  }
})

test("a pair the catalog refused is not asked again on the next listing", async () => {
  // Measured 2026-11-30/12-01 on one account: 1500 refused catalog reads and
  // 1447 CLAW permission checks in 12 hours, every one of them from a listing
  // (the card, a re-list, a route), with the same pair refused each time.
  forgetCatalogCooldowns()
  const { record } = officeAceRecord("DOM2", "OLDK", "OLDS")
  const hits = []
  const fetcher = refusingCatalog(hits)

  const first = await drive({ on: true, record, fetcher, hits })
  assert.deepEqual(Object.keys(first.models), ["static_a"])
  assert.equal(hits.filter((h) => h.includes("/v2/models")).length, 1, "the catalog is read once")

  // the same pair, listed again: nothing goes out
  const second = await drive({ on: true, record, fetcher, hits })
  assert.deepEqual(Object.keys(second.models), ["static_a"])
  assert.equal(second.models[Symbol.for("magpie.fellBack")], true, "the card says these are not the account's")
  assert.equal(hits.filter((h) => h.includes("/v2/models")).length, 1, "still one catalog read")
  assert.equal(hits.filter((h) => h.includes("client-permission-validate")).length, 0, "and no CLAW read")
})

test("a renewed pair is read at once, and a clock past the wait reads again", async () => {
  forgetCatalogCooldowns()
  let clock = 1_000_000
  const now = () => clock
  const hits = []
  const fetcher = async (url) => {
    hits.push(String(url))
    if (String(url).includes("/v2/models")) return new Response("denied", { status: 401 })
    return Response.json({})
  }
  const listed = async (record) => {
    const client = { auth: { set: async () => {}, get: async () => record }, app: { log() {} } }
    const plugin = await OfficeAceAuthPlugin({ client, magpie: magpie(true) }, { fetch: fetcher, now })
    return plugin.provider.models({ models: { static_a: {} } }, { auth: record })
  }

  const stale = officeAceRecord("DOM3", "OLDK", "OLDS")
  await listed(stale.record)
  const reads = () => hits.filter((h) => h.includes("/v2/models")).length
  assert.equal(reads(), 1)
  await listed(stale.record)
  assert.equal(reads(), 1, "the cooled pair is not read again")

  // another sign-in minted a new pair: that is a different question, asked at once
  await listed(officeAceRecord("DOM3", "NEWK", "NEWS").record)
  assert.equal(reads(), 2, "a new pair is read without waiting")

  // and the clock alone brings the old pair back to the vendor after the wait
  clock += 4 * 60 * 1000
  await listed(stale.record)
  assert.equal(reads(), 3, "past the wait the pair is tried once more")
})

test("a vendor that did not answer is cooled on a shorter ladder than a refusal", async () => {
  // A 5xx or a timeout is the catalog being briefly unwell, and repeating the
  // ask at once is exactly as expensive as repeating a 401: measured
  // 2026-12-01, sixty-four listings of one account all timed out together and
  // every one of them asked again on the next draw. So it is remembered — but
  // on its own ladder, half a minute first, because a vendor that cannot be
  // reached usually comes back by itself, while a refused pair waits on a
  // re-mint that takes minutes.
  forgetCatalogCooldowns()
  const { record } = officeAceRecord("DOM4", "OLDK", "OLDS")
  const hits = []
  const fetcher = async (url) => {
    hits.push(String(url))
    if (String(url).includes("/v2/models")) return new Response("late", { status: 503 })
    return Response.json({})
  }
  const reads = () => hits.filter((h) => h.includes("/v2/models")).length
  const first = await drive({ on: true, record, fetcher, hits })
  assert.deepEqual(Object.keys(first.models), ["static_a"])
  assert.equal(first.models[Symbol.for("magpie.fellBack")], true, "the card says these are not the account's")
  assert.equal(reads(), 1)

  // the next listing inside the wait costs nothing
  const second = await drive({ on: true, record, fetcher, hits })
  assert.equal(second.models[Symbol.for("magpie.fellBack")], true)
  assert.equal(reads(), 1, "the unwell vendor is not asked again yet")

  // and a clock past that wait reads once more — the ladder is not a refusal's
  const clock = () => 1_000_000
  assert.equal(noteCatalogUnwell("K", "P", clock()), 30 * 1000, "half a minute first")
  assert.equal(noteCatalogUnwell("K", "P", clock() + 30 * 1000), 2 * 60 * 1000)
  assert.equal(noteCatalogUnwell("K", "P", clock() + 150 * 1000), 5 * 60 * 1000)
  assert.equal(noteCatalogUnwell("K", "P", clock() + 450 * 1000), 5 * 60 * 1000, "and stays there")
})

test("a listing that answered leaves no cooldown behind", async () => {
  // The two books are cleared together: a pair that answered is neither
  // refused nor unwell, and the next listing must not read either as one.
  forgetCatalogCooldowns()
  const { record } = officeAceRecord("DOM5", "GOODK", "GOODS")
  const hits = []
  const fetcher = async (url) => {
    hits.push(String(url))
    if (String(url).includes("/v2/models")) return Response.json([{ id: "static_a", name: "Static A" }])
    if (String(url).includes("/v1/model-token-rates")) return Response.json([{ model_name: "static_a", cost_coefficient: 1 }])
    return Response.json({})
  }
  const clock = () => 1_000_000
  const first = await drive({ on: true, record, fetcher, hits, now: clock })
  assert.equal(first.error, undefined)
  assert.equal(catalogCooldown("DOM5", "GOODK:GOODS:", clock()), null)
  assert.equal(unwellCooldown("DOM5", "GOODK:GOODS:", clock()), null)
})

test("each refusal in a row waits longer: a minute, five, then thirty", () => {
  // The escalation is the point: one refusal at a listing is a blip, a pair
  // refused all afternoon is not going to answer on the next draw. Counted per
  // pair, and a pair that answers starts over.
  forgetCatalogCooldowns()
  const at = (ms) => 1_000_000 + ms
  assert.equal(noteCatalogRefusal("ACC", "K:S:", at(0)), 60 * 1000)
  assert.equal(noteCatalogRefusal("ACC", "K:S:", at(60 * 1000)), 5 * 60 * 1000)
  assert.equal(noteCatalogRefusal("ACC", "K:S:", at(6 * 60 * 1000)), 30 * 60 * 1000)
  assert.equal(noteCatalogRefusal("ACC", "K:S:", at(36 * 60 * 1000)), 30 * 60 * 1000, "and stays there")

  // a different pair of the same account is its own count
  assert.equal(noteCatalogRefusal("ACC", "N:S:", at(36 * 60 * 1000)), 60 * 1000)

  // a pair that answered is forgotten, whatever it had counted before
  clearCatalogCooldown("ACC", "K:S:")
  assert.equal(noteCatalogRefusal("ACC", "K:S:", at(40 * 60 * 1000)), 60 * 1000)

  // and a refusal long after the last episode is a new one, not a fourth strike
  assert.equal(noteCatalogRefusal("ACC", "X:S:", at(0)), 60 * 1000)
  assert.equal(noteCatalogRefusal("ACC", "X:S:", at(90 * 60 * 1000)), 60 * 1000)
})

test("a wait that ran out is not a cooldown, and still counts the strikes", () => {
  forgetCatalogCooldowns()
  const at = (ms) => 1_000_000 + ms
  noteCatalogRefusal("ACC2", "K:S:", at(0))
  // inside the minute: cold, and the listing is answered locally
  assert.ok(catalogCooldown("ACC2", "K:S:", at(30 * 1000)))
  // past it: no cooldown, so the catalog is asked again…
  assert.equal(catalogCooldown("ACC2", "K:S:", at(61 * 1000)), null)
  // …and being asked again is the second strike, not the first
  assert.equal(noteCatalogRefusal("ACC2", "K:S:", at(61 * 1000)), 5 * 60 * 1000)
})

test("listings that arrive together share one catalog read", async () => {
  // magpie reaches provider.models for every row it draws, and those arrive
  // side by side: sixty-four of them were measured giving up together on
  // 2026-12-01, three and a half milliseconds apart, because every one had
  // opened its own socket and waited out its own timeout. The read is now
  // shared, so the vendor is asked once for the whole burst.
  forgetCatalogCooldowns()
  const { record } = officeAceRecord("DOM6", "SLOWK", "SLOWS")
  const hits = []
  let release
  const gate = new Promise((res) => { release = res })
  const fetcher = async (url) => {
    hits.push(String(url))
    if (String(url).includes("/v2/models")) {
      await gate
      return new Response("denied", { status: 401 })
    }
    return Response.json({})
  }
  const reads = () => hits.filter((h) => h.includes("/v2/models")).length

  const listings = Array.from({ length: 8 }, () => drive({ on: true, record, fetcher, hits }))
  // let the eight reach the shared read before it is allowed to answer
  await new Promise((res) => setTimeout(res, 20))
  assert.equal(reads(), 1, "eight listings, one catalog read")
  release()
  const done = await Promise.all(listings)
  for (const d of done) {
    assert.equal(d.error, undefined)
    assert.equal(d.models[Symbol.for("magpie.fellBack")], true, "all eight were told the same fallback")
  }
  assert.equal(reads(), 1)
})

test("a shared read settles when it fails, so the next burst starts a new one", async () => {
  // Sharing is not caching: a read that failed is only shared while it runs, so
  // the next listing tries again instead of being handed the old failure.
  forgetCatalogCooldowns()
  let calls = 0
  await assert.rejects(
    () => oneCatalogRead("A", "B", () => { calls += 1; return Promise.reject(new Error("nope")) }),
    /nope/,
  )
  const again = await oneCatalogRead("A", "B", () => { calls += 1; return Promise.resolve("ok") })
  assert.equal(again, "ok")
  assert.equal(calls, 2, "the failed read left nothing behind")
})

test("a burst that shared one failure says so once, and counts one strike", async () => {
  // The notice and the strike belong to the read, not to the listing: eight
  // listings sharing one refused read would otherwise count eight strikes
  // (straight to the top of the ladder, half an hour) and print eight lines —
  // which is how the log got 1500 of them in the first place.
  forgetCatalogCooldowns()
  const { record } = officeAceRecord("DOM7", "BURSTK", "BURSTS")
  const said = []
  let release
  const gate = new Promise((res) => { release = res })
  const fetcher = async (url) => {
    if (String(url).includes("/v2/models")) {
      await gate
      return new Response("denied", { status: 401 })
    }
    return Response.json({})
  }
  const one = async () => {
    const client = { auth: { set: async () => {}, get: async () => record }, app: { log: (m) => said.push(m.message) } }
    const plugin = await OfficeAceAuthPlugin({ client, magpie: magpie(true) }, { fetch: fetcher })
    return plugin.provider.models({ models: { static_a: {} } }, { auth: record })
  }
  const listings = Array.from({ length: 8 }, one)
  await new Promise((res) => setTimeout(res, 20))
  release()
  const done = await Promise.all(listings)
  assert.equal(done.length, 8)
  assert.equal(said.filter((m) => m.includes("目录拉取失败")).length, 1, "one line for the burst")
  assert.equal(said.filter((m) => m.includes("被拒")).length, 1, "one strike, too")

  // one strike, not eight: the wait is still the ladder's first step. The key
  // is the account's own id when it has one and its access key id otherwise,
  // which is what this record lands on (see `coolKey` in `models`).
  const hit = catalogCooldown("AK", "BURSTK:BURSTS:", Date.now())
  assert.equal(hit?.strikes, 1, "eight listings, one strike")
})

test("a catalog read that hangs gives up inside the listing's budget", async () => {
  // magpie allows this hook 20 s and keeps no answer that came late, so a read
  // that outlived the budget answered nobody and was asked again next listing.
  // The whole path — the heal, the catalog, the rates table — now spends one
  // deadline, and the request's own timeout is what is left of it.
  forgetCatalogCooldowns()
  const { record } = officeAceRecord("DOM8", "HANGK", "HANGS")
  const hits = []
  const fetcher = async (url, init) => {
    hits.push(String(url))
    if (String(url).includes("/v2/models")) {
      // never answers on its own: only the signal ends it
      return new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal.reason ?? new Error("aborted")))
      })
    }
    return Response.json({})
  }
  const client = { auth: { set: async () => {}, get: async () => record }, app: { log() {} } }
  const plugin = await OfficeAceAuthPlugin({ client, magpie: magpie(true) }, { fetch: fetcher, budgetMs: 60 })
  const started = Date.now()
  const models = await plugin.provider.models({ models: { static_a: {} } }, { auth: record })
  const spent = Date.now() - started
  assert.equal(models[Symbol.for("magpie.fellBack")], true, "the table came back, not an error")
  assert.ok(spent < 2_000, `gave up in ${spent} ms, not the 30 s the request used to allow`)
  // and it is remembered as the vendor not answering, on the shorter ladder
  const hit = unwellCooldown("AK", "HANGK:HANGS:", Date.now())
  assert.ok(hit, "a timeout is remembered, not retried on every listing")
})

test("a 4xx that blames the pair is a refusal; a 5xx and a timeout are not", async () => {
  // The two books have to stay apart: a refused pair is healed by re-minting it
  // and waits minutes, a vendor that did not answer usually comes back by
  // itself. An `APIG.1009` on a 400 names the pair just as a 401 does.
  forgetCatalogCooldowns()
  const { record } = officeAceRecord("DOM9", "CLASSK", "CLASSS")
  const withCatalog = (answer) => async (url) => {
    if (String(url).includes("/v2/models")) return answer()
    return Response.json({})
  }
  const reads = async (fetcher) => {
    const hits = []
    const wrapped = async (url) => { hits.push(String(url)); return fetcher(url) }
    const client = { auth: { set: async () => {}, get: async () => record }, app: { log() {} } }
    const plugin = await OfficeAceAuthPlugin({ client, magpie: magpie(true) }, { fetch: wrapped })
    await plugin.provider.models({ models: { static_a: {} } }, { auth: record })
    return hits.filter((h) => h.includes("/v2/models")).length
  }

  // 400 naming the pair: a refusal, so the second listing does not ask
  await reads(withCatalog(() => new Response("APIG.1009 invalid app key", { status: 400 })))
  assert.ok(catalogCooldown("AK", "CLASSK:CLASSS:", Date.now()), "APIG.1009 is a refusal")
  forgetCatalogCooldowns()

  // 500 on the same pair: not a refusal; the shorter ladder instead
  await reads(withCatalog(() => new Response("boom", { status: 500 })))
  assert.equal(catalogCooldown("AK", "CLASSK:CLASSS:", Date.now()), null, "a 5xx is not a refusal")
  assert.ok(unwellCooldown("AK", "CLASSK:CLASSS:", Date.now()), "a 5xx is the vendor not answering")
})
