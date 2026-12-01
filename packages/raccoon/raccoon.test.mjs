import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { RaccoonAuthPlugin, _internal } from "./index.mjs"
import { _internal as raccoonExtras } from "./extras.mjs"

function fakeJwt(claims) {
  const h = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url")
  const p = Buffer.from(JSON.stringify(claims)).toString("base64url")
  return `${h}.${p}.sig`
}

let server = null
let tempDir = null
let topDir = null

// No test may reach the real network: a test that starts no server points at a
// port nothing listens on.
// (accountPhoneOf reads user_info; pointing at the real site made the suite
// depend on the network — review #486, point 1.)
beforeEach(() => {
  process.env.RACCOON_MAIN_SITE_URL = "http://127.0.0.1:9"
  // the top balance a past host saw is kept on disk: never the real ~/.config
  topDir = mkdtempSync(join(tmpdir(), "raccoon-top-"))
  process.env.RACCOON_TOP_BALANCE_FILE = join(topDir, "raccoon-top-balance.json")
})

afterEach(() => {
  server?.stop(true)
  server = null
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true })
    tempDir = null
  }
  delete process.env.RACCOON_MAIN_SITE_URL
  delete process.env.RACCOON_BOX_AGENT_CONFIG_DIR
  delete process.env.RACCOON_TOP_BALANCE_FILE
  if (topDir) rmSync(topDir, { recursive: true, force: true })
  topDir = null
  _internal.topBalance.clear()
  _internal.renewed.clear()
  _internal.renewing.clear()
  _internal.notBefore.clear()
  _internal.popupGrantReported.clear()
  _internal.checkinInFlight.clear()
})

function startServer(routes) {
  server = Bun.serve({
    port: 0,
    async fetch(req) {
      const u = new URL(req.url)
      const key = `${req.method} ${u.pathname}`
      const handler = routes[key] || routes[u.pathname]
      if (!handler) return new Response(JSON.stringify({ code: 404, message: "not found" }), { status: 404 })
      return handler(req, u)
    },
  })
  process.env.RACCOON_MAIN_SITE_URL = `http://127.0.0.1:${server.port}`
  return server
}

test("decodes JWT claims and converts hex user id to decimal", () => {
  const tok = fakeJwt({ iss: "74350b", name: "RaccoonMason", exp: 1800000000 })
  const claims = _internal.decodeJwtClaims("Bearer " + tok)
  expect(_internal.extractUserId(claims)).toBe("7615755")
  expect(_internal.extractDisplayName(claims)).toBe("RaccoonMason")
  expect(_internal.jwtExpiryMs(tok)).toBe(1800000000 * 1000)
})

test("parses model_catalog entries with effective multiplier and limited_free", () => {
  const models = _internal.parseCatalog({
    code: 0,
    data: {
      categories: [
        {
          type: "chat",
          models: [
            {
              name: "raccoon-8c4485",
              description: "Raccoon-Work",
              tags: ["general", "code", "vision", "reasoning"],
              params: { context_window: 1000000, max_tokens: 100000 },
              billing_multiplier: 1,
              billing_effective_multiplier: 1,
            },
            {
              name: "sn-sensenova-6-8-flash",
              description: "SenseNova-6.8-Flash",
              tags: ["general", "vision", "fast"],
              params: { context_window: 256000, max_tokens: 63999 },
              billing_multiplier: 0.5,
              billing_effective_multiplier: 0,
              billing_status: "limited_free",
            },
          ],
        },
      ],
    },
  })
  expect(models.find((m) => m.id === "raccoon-8c4485")).toMatchObject({
    id: "raccoon-8c4485",
    name: "Raccoon-Work",
    context: 1000000,
    output: 100000,
    images: true,
    free: false,
    rate: 1,
  })
  expect(models.find((m) => m.id === "sn-sensenova-6-8-flash")).toMatchObject({
    id: "sn-sensenova-6-8-flash",
    name: "SenseNova-6.8-Flash",
    images: true,
    free: true,
    rate: 0,
    rateWas: 0.5,
  })
})

test("parses callback URL and direct tokens", () => {
  expect(_internal.parseCallbackInput("office-raccoon://auth/callback?code=abc123&state=s1", "s1")).toEqual({
    code: "abc123",
  })
  expect(() => _internal.parseCallbackInput("office-raccoon://auth/callback?code=abc123&state=wrong", "s1")).toThrow()
  const tok = fakeJwt({ iss: "74350b", exp: 1800000000 })
  expect(_internal.parseCallbackInput(tok, "s1")).toEqual({
    direct: { access: tok, refresh: "" },
  })
})

test("rewrites SSE chunk model name and normalizes CRLF endings", async () => {
  const body = 'data: {"id":"1","model":"internal-raccoon","choices":[{"delta":{"content":"hi"}}]}\r\n\r\ndata: [DONE]\r\n\r\n'
  const orig = new Response(body, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  })
  const rewritten = await _internal.rewriteSseModel(orig, "sn-glm-5-3", "kept")
  expect(rewritten.headers.get("x-magpie-sign-in")).toBe("kept")
  const text = await rewritten.text()
  expect(text).toContain('"model":"sn-glm-5-3"')
  expect(text).not.toContain("\r")
  expect(text).toContain("data: [DONE]")
})

test("refresh 400 params_invalid_error marks signIn expired and uses details", async () => {
  startServer({
    "POST /api/web/auth/v1/refresh": () =>
      new Response(
        JSON.stringify({
          code: 100002,
          message: "params_invalid_error",
          details: "refresh token is invalid or expired",
        }),
        { status: 400, headers: { "content-type": "application/json" } },
      ),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const staleTok = fakeJwt({ iss: "74350b", exp: Math.floor(Date.now() / 1000) - 10 })
  const u = await hooks.auth.usage(async () => ({
    type: "oauth",
    access: staleTok,
    refresh: "bad-rt",
    expires: Date.now() - 10_000,
  }))
  expect(u.signIn).toBe("expired")
  expect(u.error).toContain("refresh token is invalid or expired")
})

test("refresh 429 limiter answer leaves signIn alone, so the seat is not marked expired", async () => {
  startServer({
    "POST /api/web/auth/v1/refresh": () =>
      new Response(
        JSON.stringify({
          code: 200103,
          message: "limiter_request_error",
          details: "request exceed max time, retry after:0s",
        }),
        { status: 429, headers: { "content-type": "application/json" } },
      ),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const staleTok = fakeJwt({ iss: "74350b", exp: Math.floor(Date.now() / 1000) - 10 })
  const u = await hooks.auth.usage(async () => ({
    type: "oauth",
    access: staleTok,
    refresh: "rt-busy",
    expires: Date.now() - 10_000,
  }))
  // a 429 says "ask again", not "sign in again": magpie marks an account on
  // "expired" and then skips it for the rest of the token's life
  expect(u.signIn).not.toBe("expired")
  expect(u.error).toContain("request exceed max time")
})

test("a limiter's retry after is read and honoured, not beaten every thirty seconds", async () => {
  let hits = 0
  startServer({
    "POST /api/web/auth/v1/refresh": () => {
      hits += 1
      return new Response(
        JSON.stringify({
          code: 200103,
          message: "limiter_request_error",
          details: "request exceed max time, retry after:44s",
        }),
        { status: 429, headers: { "content-type": "application/json" } },
      )
    },
  })
  const seat = {
    access: fakeJwt({ iss: "74350b", exp: Math.floor(Date.now() / 1000) - 10 }),
    refresh: "rt-held",
    expires: Date.now() - 10_000,
  }
  const first = await _internal.renewToken(seat, async () => {}).catch((e) => e)
  expect(first.retryAfterMs).toBe(44_000)

  // magpie asks again on its own 30s timer whatever the answer said. Asking
  // again before the vendor said to cannot succeed — nothing about the token
  // changed — and spends another slot of the same allowance to learn that.
  const second = await _internal.renewToken(seat, async () => {}).catch((e) => e)
  expect(hits).toBe(1)
  expect(second.message).toContain("限流中")
  expect(second.retryAfterMs).toBeGreaterThan(40_000)
  expect(second.retryAfterMs).toBeLessThanOrEqual(44_000)

  // and it is a wait, not a verdict: the seat was not marked expired either time
  expect(first.signIn).toBeUndefined()
  expect(second.signIn).toBeUndefined()
})

test("a retry after in the past is not remembered, so the next ask goes out", async () => {
  let hits = 0
  startServer({
    "POST /api/web/auth/v1/refresh": () => {
      hits += 1
      return Response.json({
        code: 0,
        data: {
          access_token: fakeJwt({ iss: "74350b", exp: Math.floor(Date.now() / 1000) + 3600 }),
          refresh_token: "RT-NEXT",
        },
      })
    },
  })
  const seat = { access: "sk-STALE", refresh: "rt-free", expires: Date.now() - 10_000 }
  // a wait that already passed must not hold the seat back
  _internal.notBefore.set("rt-free", Date.now() - 1)
  const r = await _internal.renewToken(seat, async () => {})
  expect(hits).toBe(1)
  expect(r.refresh).toBe("RT-NEXT")
  expect(_internal.notBefore.has("rt-free")).toBe(false)
})

test("a 401 whose renewal the limiter held is not reported as an expired sign-in", async () => {
  startServer({
    "POST /api/web/llm/v2/chat/completions": () =>
      new Response(JSON.stringify({ error: { message: "unauthorized" } }), { status: 401 }),
    "POST /api/web/auth/v1/refresh": () =>
      new Response(
        JSON.stringify({
          code: 200103,
          message: "limiter_request_error",
          details: "request exceed max time, retry after:44s",
        }),
        { status: 429, headers: { "content-type": "application/json" } },
      ),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const staleTok = fakeJwt({ iss: "74350b", exp: Math.floor(Date.now() / 1000) - 10 })
  const loaded = await hooks.auth.loader(async () => ({
    type: "oauth",
    access: staleTok,
    refresh: "rt-busy-401",
    // not yet due, so only the request's own 401 sends it to the refresh
    expires: Date.now() + 3600_000,
  }))
  const res = await loaded.fetch(`${loaded.baseURL}/chat/completions`, {
    method: "POST",
    body: "{}",
  })
  // the request did fail, but the sign-in did not: magpie marks the seat on
  // "expired" and then skips it for thirty days over a busy second
  expect(res.status).toBe(401)
  expect(res.headers.get("x-magpie-sign-in")).toBe("kept")
})

test("a refresh_conflict on a request's 401 retry heals instead of signing the seat out", async () => {
  tempDir = mkdtempSync(join(tmpdir(), "raccoon-test-"))
  process.env.RACCOON_BOX_AGENT_CONFIG_DIR = tempDir
  const staleTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) - 10 })
  const appTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 7200 })
  const appRef = "R-app-2"
  // the desktop app already rotated the pair; the seat holds the spent one
  writeFileSync(
    join(tempDir, "auth.json"),
    JSON.stringify({ access_token: appTok, refresh_token: appRef }),
    "utf8",
  )
  let chatCalls = 0
  const seen = []
  startServer({
    "POST /api/web/llm/v2/chat/completions": async (req) => {
      chatCalls += 1
      seen.push(req.headers.get("authorization"))
      if (chatCalls === 1) {
        return Response.json({ code: 200003, message: "authorization_verify_error" }, { status: 401 })
      }
      return Response.json({ choices: [{ message: { content: "ok" } }], model: "sn-kimi-k3" })
    },
    "POST /api/web/auth/v1/refresh": () =>
      Response.json(
        { code: 200822, message: "refresh_conflict", details: "refresh token conflict or reused" },
        { status: 400 },
      ),
  })
  let stored = { type: "oauth", access: staleTok, refresh: "R-spent", expires: Date.now() - 10_000 }
  const hooks = await RaccoonAuthPlugin({
    client: {
      auth: {
        set: async ({ body }) => {
          stored = body
        },
      },
    },
  })
  const loaded = await hooks.auth.loader(async () => stored)
  const res = await loaded.fetch(`${loaded.baseURL}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: "sn-kimi-k3", messages: [{ role: "user", content: "hi" }] }),
  })
  expect(res.status).toBe(200)
  expect(res.headers.get("x-magpie-sign-in")).toBe("renewed")
  expect(seen[1]).toBe(`Bearer ${appTok}`)
  expect(stored.access).toBe(appTok)
  // the app's auth.json holds an IAM ticket, not a rotating pair, so the seat
  // keeps the refresh token it signed in with
  expect(stored.refresh).toBe("R-spent")
})

test("desktop sign-in is read-only and never writes or refreshes auth.json", async () => {
  tempDir = mkdtempSync(join(tmpdir(), "raccoon-test-"))
  process.env.RACCOON_BOX_AGENT_CONFIG_DIR = tempDir
  const authFile = join(tempDir, "auth.json")
  const staleTok = fakeJwt({ iss: "74350b", name: "DeskUser", exp: Math.floor(Date.now() / 1000) - 10 })
  const originalContent = JSON.stringify({ access_token: staleTok, refresh_token: "D1" }, null, 2)
  writeFileSync(authFile, originalContent)

  let refreshCalled = false
  startServer({
    "POST /api/web/auth/v1/refresh": () => {
      refreshCalled = true
      return Response.json({ code: 0, data: { access_token: "x", refresh_token: "D2" } })
    },
  })

  // a seat with no token of its own, as one added before the seat's own
  // token was saved: the app's stale account is read, never written
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const res = await hooks.auth.usage(async () => ({ type: "oauth", source: "desktop" }))
  expect(refreshCalled).toBe(false)
  expect(res.signIn).toBe("expired")
  expect(await Bun.file(authFile).text()).toBe(originalContent)
})

test("a desktop seat is named by its phone, not by the app's `name`", async () => {
  tempDir = mkdtempSync(join(tmpdir(), "raccoon-test-"))
  process.env.RACCOON_BOX_AGENT_CONFIG_DIR = tempDir
  writeFileSync(join(tempDir, "auth.json"), JSON.stringify({
    access_token: fakeJwt({ iss: "74350b", name: "raccoon-pu-01a1365c", exp: Math.floor(Date.now() / 1000) + 3600 }),
    refresh_token: "D1",
  }))
  startServer({
    "/api/web/auth/v1/user_info": () => Response.json({ code: 0, data: { phone: "13800138000", name: "RaccoonBenjamin" } }),
  })

  const hooks = await RaccoonAuthPlugin({ client: {} })
  const method = hooks.auth.methods.find((m) => m.label?.includes("desktop") || m.label?.includes("桌面"))
  const flow = await method.authorize()
  const res = await flow.callback()
  expect(res.type).toBe("success")
  // accountId stays main's computation (the app's name); the phone is a record field
  expect(res.accountId).toBe("raccoon-pu-01a1365c")
  expect(res.phone).toBe("138****8000")
  expect(res.cardName).toBe("138****8000")
  expect(res.uid).toBeTruthy()
})

// Where Raccoon desktop 1.1.3 keeps auth.json, read from its app.asar:
// clientProfile.ts puts the box-agent home at <profile>/agent, the profile at
// app.getPath("appData")/office-raccoon on macOS and at ~/.office-raccoon on
// Windows; older installs keep ~/.box-agent/config/auth.json.
test("desktop auth.json candidates follow each OS's profile layout", () => {
  const home = "/h"
  expect(_internal.desktopAuthCandidates(home, "darwin", {})).toEqual([
    join(home, "Library", "Application Support", "office-raccoon", "agent", "config", "auth.json"),
    join(home, ".box-agent", "config", "auth.json"),
  ])
  expect(_internal.desktopAuthCandidates(home, "win32", {})).toEqual([
    join(home, ".office-raccoon", "agent", "config", "auth.json"),
    join(home, "AppData", "Roaming", "office-raccoon", "agent", "config", "auth.json"),
    join(home, ".box-agent", "config", "auth.json"),
  ])
  expect(_internal.desktopAuthCandidates(home, "win32", { APPDATA: "/ad" })[1]).toBe(
    join("/ad", "office-raccoon", "agent", "config", "auth.json"),
  )
  expect(_internal.desktopAuthCandidates(home, "linux", {})).toEqual([
    join(home, ".config", "office-raccoon", "agent", "config", "auth.json"),
    join(home, ".box-agent", "config", "auth.json"),
  ])
  expect(_internal.desktopAuthCandidates(home, "darwin", { BOX_AGENT_CONFIG_DIR: "/custom" })).toEqual([
    join("/custom", "auth.json"),
  ])
})

test("desktop auth.json is found at both the current and the legacy layout", async () => {
  tempDir = mkdtempSync(join(tmpdir(), "raccoon-home-"))
  const tok = fakeJwt({ iss: "74350b", name: "DeskUser", exp: Math.floor(Date.now() / 1000) + 3600 })
  const body = JSON.stringify({ access_token: tok, office_identity: "personal" })
  const candidates = _internal.desktopAuthCandidates(tempDir, "darwin", {})
  const [current, legacy] = candidates

  expect(_internal.desktopAuthPath(candidates)).toBe(current) // neither: the first, read as signed out

  // the box-agent build keeps the file here
  mkdirSync(dirname(legacy), { recursive: true })
  writeFileSync(legacy, body)
  expect(_internal.desktopAuthPath(candidates)).toBe(legacy)

  // the profile build writes here instead; it wins when both exist
  mkdirSync(dirname(current), { recursive: true })
  writeFileSync(current, body)
  expect(_internal.desktopAuthPath(candidates)).toBe(current)

  // and the sign-in reads it, through the env override this file's other
  // desktop tests use (Bun's homedir() can't be moved after start)
  const prev = process.env.RACCOON_BOX_AGENT_CONFIG_DIR
  process.env.RACCOON_BOX_AGENT_CONFIG_DIR = dirname(current)
  try {
    const hooks = await RaccoonAuthPlugin({ client: {} })
    const method = hooks.auth.methods.find((m) => m.label.includes("桌面端"))
    const res = await (await method.authorize()).callback()
    expect(res.type).toBe("success")
    expect(res.access).toBe(tok)
  } finally {
    if (prev === undefined) delete process.env.RACCOON_BOX_AGENT_CONFIG_DIR
    else process.env.RACCOON_BOX_AGENT_CONFIG_DIR = prev
  }
})

test("usage does not invent 300/9000 floors when bills do not cover balance", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  startServer({
    "GET /api/web/points/v1/balance": () =>
      Response.json({
        code: 0,
        data: { available_points: 500, daily_points: 0, reward_points: 500, monthly_points: 0, topup_points: 0 },
      }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const u = await hooks.auth.usage(async () => ({
    type: "oauth",
    access: validTok,
    refresh: "rt1",
    expires: Date.now() + 3600_000,
  }))
  // no floors are invented: the day's bucket is 0 and the reward's 500 is
  // permanent, each said as itself (#3950, and the day's own split)
  expect(u.windows).toEqual([
    { name: "每日积分", used: 100, unit: "credits", resetsAt: expect.any(String), span: 86400 },
    { name: "永久积分", balance: 500, unit: "credits" },
  ])
})

test("a day read without its bills still shows a balance and still says when it ends", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  const read = async (bills) => {
    startServer({
      "GET /api/web/points/v1/balance": () =>
        Response.json({
          code: 0,
          data: { available_points: 8252, daily_points: 752, reward_points: 7500, monthly_points: 0, topup_points: 0 },
        }),
      "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
      "GET /api/web/points/v1/bills": bills,
    })
    const hooks = await RaccoonAuthPlugin({ client: {} })
    return hooks.auth.usage(async () => ({ type: "oauth", access: validTok, refresh: "rt1", expires: Date.now() + 3600_000 }))
  }
  const empty = () => Response.json({ code: 0, data: { items: [] } })
  const failed = () => new Response("bad gateway", { status: 502 })
  const noExpiry = () =>
    Response.json({ code: 0, data: { items: [{ bill_id: "d1", biz_type: "daily_grant", points: 300 }] } })

  // Every way the day can be read without a grant to quote a limit from: the
  // bills are empty (the vendor writes them one to three minutes behind the
  // grant), the read failed, or the grant carries no `expire_at`. All three
  // land on the balance reading, and all three must carry the same fields.
  for (const [why, bills] of [["empty", empty], ["a failed read", failed], ["a grant with no expire_at", noExpiry]]) {
    const u = await read(bills)
    const day = u.windows.find((w) => w.name === "每日积分")
    // the balance is what the card shows (magpie's quotaText reads a balance
    // before a share), so the day reads the same as one whose bills were read
    expect({ why, balance: day.balance }).toEqual({ why, balance: 752 })
    // and it names when the day ends: without a reset and a lapse magpie's
    // Seat.Soon stays zero, and Smart files that seat behind every seat that
    // told a renewal, for good (routes/strategies.go) — the account is then
    // never picked while any other in the pool has credit left
    expect({ why, resetsAt: day.resetsAt }).toEqual({ why, resetsAt: _internal.beijingMidnightIso() })
    expect({ why, span: day.span }).toEqual({ why, span: 86400 })
    expect({ why, runsOutAt: day.runsOutAt }).toEqual({ why, runsOutAt: _internal.beijingDayEndIso() })
  }

  // a day whose bills were read says the same two things, and the same figure
  const grant = () =>
    Response.json({
      code: 0,
      data: { items: [{ bill_id: "d1", biz_type: "daily_grant", points: 300, expire_at: `${_internal.beijingTodayKey()}T23:59:59+08:00` }] },
    })
  const read_ = (await read(grant)).windows.find((w) => w.name === "每日积分")
  expect(read_.balance).toBe(752)
  expect(read_.resetsAt).toBe(_internal.beijingMidnightIso())
  expect(read_.span).toBe(86400)
})

test("usage keeps the day's window aside while it pays, and lets the wallet weigh once it does not", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  const reply = (daily, reward) => () =>
    Response.json({
      code: 0,
      data: { available_points: daily + reward, daily_points: daily, reward_points: reward, monthly_points: 0, topup_points: 0 },
    })
  const bills = () =>
    Response.json({
      code: 0,
      data: {
        items: [
          { bill_id: "d1", biz_type: "daily_grant", points: 300, expire_at: "2029-10-18T23:59:59+08:00" },
          { bill_id: "r1", biz_type: "reward_grant", points: 9000 },
        ],
      },
    })
  const read = async (balanceRE, billsRE) => {
    startServer({
      "GET /api/web/points/v1/balance": balanceRE,
      "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
      "GET /api/web/points/v1/bills": billsRE,
    })
    const hooks = await RaccoonAuthPlugin({ client: {} })
    return hooks.auth.usage(async () => ({ type: "oauth", access: validTok, refresh: "rt1", expires: Date.now() + 3600_000 }))
  }
  // the day still holds something: the wallet must not weigh at all, or the
  // pool parks on whichever account keeps the most permanent points
  const paying = await read(reply(300, 9000), bills)
  expect(paying.windows[0]).toMatchObject({ name: "每日积分", used: 0, display: "0 / 300", amount: 0, limit: 300, span: 86400 })
  expect(paying.windows[1]).toEqual({ name: "永久积分", balance: 9000, unit: "credits", aside: true })

  // the day is spent: the wallet joins beside a share at 100, so it never
  // outranks an account whose day still has something in it
  const spent = await read(reply(0, 9000), bills)
  expect(spent.windows[0]).toMatchObject({ name: "每日积分", used: 100 })
  expect(spent.windows[1]).toEqual({ name: "永久积分", balance: 9000, unit: "credits" })

  // an empty wallet is no window at all: a lone balance of 0 reads as used up
  const none = await read(reply(0, 0), bills)
  expect(none.windows.map((w) => w.name)).toEqual(["每日积分"])
})

test("a balance reply that names no balance makes no window, an unknown not a zero", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  startServer({
    // a success with no number in it: 0 would claim the account is spent out,
    // and routing would bench it. Both reads are asked (plugins #520), and
    // neither names one, so usage says the error rather than a zero.
    "GET /api/web/points/v1/balance": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/office/v3/setting_info": () => Response.json({ code: 0, data: { theme: "light" } }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const u = await hooks.auth.usage(async () => ({
    type: "oauth",
    access: validTok,
    refresh: "rt1",
    expires: Date.now() + 3600_000,
  }))
  expect(u.windows).toBeUndefined()
  expect(u.error).toBe("balance has no available_points")
})

test("the name usage puts on the card is the phone, not the JWT's name (review #486)", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "RaccoonBenjamin", exp: Math.floor(Date.now() / 1000) + 3600 })
  startServer({
    "GET /api/web/points/v1/balance": () =>
      Response.json({
        code: 0,
        data: { available_points: 500, daily_points: 0, reward_points: 500, monthly_points: 0, topup_points: 0 },
      }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  // magpie shows usage's user as the card's name; the JWT's name is on the
  // record too, and the phone must win
  const u = await hooks.auth.usage(async () => ({
    type: "oauth",
    access: validTok,
    refresh: "rt1",
    expires: Date.now() + 3600_000,
    accountId: "Raccoon-7615755",
    phone: "138****8000",
    cardName: "138****8000",
    name: "RaccoonBenjamin",
  }))
  expect(u.user).toBe("138****8000")
})

test("usage reports the day's share and the permanent wallet apart, from the vendor's own buckets", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  startServer({
    "GET /api/web/points/v1/balance": () =>
      Response.json({
        code: 0,
        data: { available_points: 9519, daily_points: 519, reward_points: 9000, monthly_points: 0, topup_points: 0 },
      }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": () =>
      Response.json({
        code: 0,
        data: {
          items: [
            { bill_id: "b1", biz_type: "daily_grant", points: 300, expire_at: "2029-10-18T23:59:59+08:00" },
            { bill_id: "b2", biz_type: "daily_grant", points: 300, expire_at: "2029-10-17T23:59:59+08:00" },
            { bill_id: "b3", biz_type: "reward_grant", points: 9000 },
          ],
        },
      }),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const u = await hooks.auth.usage(async () => ({
    type: "oauth",
    access: validTok,
    refresh: "rt1",
    expires: Date.now() + 3600_000,
  }))
  expect(u.balance).toBeUndefined()
  // 519 of the day's 600 is still there, so the wallet is aside: draining the
  // day across the pool comes before touching anyone's permanent points
  expect(u.windows).toEqual([
    {
      name: "每日积分",
      // the balance beside the share: this is what the card shows (magpie's
      // quotaText reads a balance first), so the day reads the same whether
      // or not the bills could be read
      balance: 519,
      used: 13.5,
      display: "81 / 600",
      amount: 81,
      limit: 600,
      unit: "credits",
      resetsAt: expect.any(String),
      span: 86400,
      runsOutAt: "2029-10-17T15:59:59.000Z",
      runsOut: 300,
    },
    { name: "永久积分", balance: 9000, unit: "credits", aside: true },
  ])
  // the day's limit is the grants that lapse, not every grant: counting the
  // 9000 reward into it would make the day read 9294 / 9600 used
  expect(u.windows[0].limit).toBe(600)
})

// plugins #223: a page holds the newest 100 rows and offset is ignored, so
// on a busy account the grants a balance is made of fall out of view. Asking
// for "type=income" is what keeps the window (upstream 0.2.x, plugins #223).
test("usage asks for income bills so a busy account keeps its Credits window", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  // newest first, as the endpoint answers: 1200 spends, then the grants
  const items = []
  for (let i = 0; i < 1200; i++) items.push({ bill_id: `s${i}`, biz_type: "consume", points: -1 })
  items.push({ bill_id: "g1", biz_type: "daily_grant", points: 300, expire_at: "2029-10-24T23:59:59+08:00" })
  items.push({ bill_id: "g2", biz_type: "reward_grant", points: 3000 })
  items.push({ bill_id: "g3", biz_type: "reward_grant", points: 3000 })
  const grantees = [
    { bill_id: "g1", biz_type: "daily_grant", points: 300, expire_at: "2029-10-24T23:59:59+08:00" },
    { bill_id: "g2", biz_type: "reward_grant", points: 3000 },
    { bill_id: "g3", biz_type: "reward_grant", points: 3000 },
  ]
  const asked = []
  startServer({
    "GET /api/web/points/v1/balance": () => Response.json({ code: 0, data: { available_points: 5100 } }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": (req, u) => {
      // offset is ignored and total is always 0, as plugins #223 found
      const type = u.searchParams.get("type")
      const limit = Number(u.searchParams.get("paging.limit"))
      asked.push({ type, limit })
      return Response.json({ code: 0, data: { items: type === "income" ? grantees : items.slice(0, limit), paging: { offset: 0, limit, total: 0 } } })
    },
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const u = await hooks.auth.usage(async () => ({ type: "oauth", access: validTok, refresh: "rt1", expires: Date.now() + 3600_000 }))
  expect(u.balance).toBeUndefined()
  expect(u.windows[0]).toMatchObject({ name: "Credits", amount: 1200, limit: 6300, display: "1200 / 6300" })
  expect(asked).toEqual([{ type: "income", limit: 200 }])
})

const iso = (ms) => new Date(ms).toISOString().replace("Z", "+00:00")
const day = 86_400_000

test("the daily pool reads used / limit like the aggregate, and a swept-late grant shows in it", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  const now = Date.now()
  startServer({
    // daily_points (1,956) also holds remainders of grants past expire_at
    // that the vendor has not swept yet; the bills only know about the live ones
    "GET /api/web/points/v1/balance": () =>
      Response.json({
        code: 0,
        data: { available_points: 9500, daily_points: 1956, reward_points: 9000, monthly_points: 0, topup_points: 0 },
      }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": () =>
      Response.json({
        code: 0,
        data: {
          items: [
            { bill_id: "d2", biz_type: "daily_grant", points: 300, expire_at: iso(now + day) },
            { bill_id: "d1", biz_type: "daily_grant", points: 300, expire_at: iso(now - day) },
            { bill_id: "r1", biz_type: "reward_grant", points: 9000 },
          ],
        },
      }),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const u = await hooks.auth.usage(async () => ({ type: "oauth", access: validTok, refresh: "rt1", expires: Date.now() + 3600_000 }))
  // the fork's split: the day's line is the vendor's own daily_points (1,956),
  // not a 2,100 ceiling with 144 read off it. The swept-late 300 is inside that
  // 1,956 already — it is why the day is not read as 600 minus something.
  expect(u.windows[0]).toMatchObject({
    name: "每日积分",
    balance: 1956,
    amount: 0,
    limit: 1956,
    display: "0 / 1956",
    unit: "credits",
    runsOutAt: new Date(Date.parse(iso(now + day))).toISOString(),
    runsOut: 300,
  })
  // the rest of the balance is permanent, and it is set aside: routing weighs
  // the day, which is what drains
  expect(u.windows[1]).toMatchObject({ name: "永久积分", balance: 9500 - 1956 })
})

test("a daily_points over 2,100 raises the pool's limit instead of reading negative", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  startServer({
    // a vendor granting 500/day (2,500 after 5 days) would break a hard 2,100
    "GET /api/web/points/v1/balance": () =>
      Response.json({
        code: 0,
        data: { available_points: 9500, daily_points: 2500, reward_points: 9000, monthly_points: 0, topup_points: 0 },
      }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": () =>
      Response.json({
        code: 0,
        data: {
          items: [
            { bill_id: "d1", biz_type: "daily_grant", points: 500, expire_at: iso(Date.now() + day) },
            { bill_id: "r1", biz_type: "reward_grant", points: 9000 },
          ],
        },
      }),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const u = await hooks.auth.usage(async () => ({ type: "oauth", access: validTok, refresh: "rt1", expires: Date.now() + 3600_000 }))
  // a vendor granting 500/day reads as itself: the limit is the vendor's own
  // daily_points, never a hard 2,100 that would show a negative remainder
  expect(u.windows[0]).toMatchObject({
    name: "每日积分",
    balance: 2500,
    amount: 0,
    limit: 2500,
    display: "0 / 2500",
  })
})

test("no daily_points in the balance keeps the card as it was (Credits only, no aside)", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  startServer({
    "GET /api/web/points/v1/balance": () => Response.json({ code: 0, data: { available_points: 9519 } }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": () =>
      Response.json({
        code: 0,
        data: { items: [{ bill_id: "r1", biz_type: "reward_grant", points: 9600 }] },
      }),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const u = await hooks.auth.usage(async () => ({ type: "oauth", access: validTok, refresh: "rt1", expires: Date.now() + 3600_000 }))
  expect(u.windows.length).toBe(1)
  expect(u.windows[0]).toMatchObject({ name: "Credits", amount: 81, limit: 9600 })
  expect(u.windows[0].aside).toBeUndefined()
})

test("usage falls back to paged bills when the vendor refuses type=income (plugins #223)", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  // newest first, as the endpoint answers: 1200 spends, then the grants
  const items = []
  for (let i = 0; i < 1200; i++) items.push({ bill_id: `s${i}`, biz_type: "consume", points: -1 })
  items.push({ bill_id: "g1", biz_type: "daily_grant", points: 300, expire_at: "2029-10-24T23:59:59+08:00" })
  items.push({ bill_id: "g2", biz_type: "reward_grant", points: 3000 })
  items.push({ bill_id: "g3", biz_type: "reward_grant", points: 3000 })
  const asked = []
  startServer({
    "GET /api/web/points/v1/balance": () => Response.json({ code: 0, data: { available_points: 5100 } }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": (req, u) => {
      if (u.searchParams.get("type")) {
        return new Response(JSON.stringify({ code: 100002, message: "params_invalid_error" }), { status: 400 })
      }
      const limit = Number(u.searchParams.get("paging.limit"))
      asked.push(limit)
      return Response.json({ code: 0, data: { items: items.slice(0, limit), paging: { offset: 0, limit, total: 0 } } })
    },
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const u = await hooks.auth.usage(async () => ({ type: "oauth", access: validTok, refresh: "rt1", expires: Date.now() + 3600_000 }))
  expect(u.balance).toBeUndefined()
  expect(u.windows[0]).toMatchObject({ name: "Credits", amount: 1200, limit: 6300, display: "1200 / 6300" })
  expect(asked).toEqual([1000, 5000])
})

// plugins #520: balance and entitlement_info answer 403 to every account,
// the vendor's own web page too; setting_info still carries the balance.
function forbidden() {
  return new Response(JSON.stringify({ code: 403, message: "Forbidden" }), { status: 403 })
}

test("usage reads the balance from setting_info when balance answers 403 (plugins #520)", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  startServer({
    "GET /api/web/points/v1/balance": forbidden,
    "GET /api/web/auth/v1/entitlement_info": forbidden,
    "GET /api/web/office/v3/setting_info": () => Response.json({ code: 0, message: "success", data: { available_points: 9599 } }),
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const u = await hooks.auth.usage(async () => ({ type: "oauth", access: validTok, refresh: "rt1", expires: Date.now() + 3600_000 }))
  expect(u.error).toBeUndefined()
  // the buckets cannot be split with neither bucket told: one wallet window
  // carries the balance, so routing still knows the account (#3950)
  expect(u.windows).toEqual([{ name: "Credits", balance: 9599, unit: "credits" }])
  // entitlement_info was not read, so the plan is not known to be Free
  expect(u.plan).toBeUndefined()
})

test("with neither balance read, usage says the error, not 0 credits (plugins #520)", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  startServer({
    "GET /api/web/points/v1/balance": forbidden,
    "GET /api/web/auth/v1/entitlement_info": forbidden,
    "GET /api/web/office/v3/setting_info": () => Response.json({ code: 0, data: { theme: "light" } }),
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const u = await hooks.auth.usage(async () => ({ type: "oauth", access: validTok, refresh: "rt1", expires: Date.now() + 3600_000 }))
  expect(u.balance).toBeUndefined()
  expect(u.windows).toBeUndefined()
  expect(u.error).toBe("Forbidden")
})

test("a readable balance asks setting_info nothing (plugins #520)", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  let asked = 0
  startServer({
    "GET /api/web/points/v1/balance": () => Response.json({ code: 0, data: { available_points: 500 } }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/office/v3/setting_info": () => {
      asked++
      return Response.json({ code: 0, data: { available_points: 1 } })
    },
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const u = await hooks.auth.usage(async () => ({ type: "oauth", access: validTok, refresh: "rt1", expires: Date.now() + 3600_000 }))
  expect(u.windows).toEqual([{ name: "Credits", balance: 500, unit: "credits" }])
  expect(asked).toBe(0)
})

// plugins #936: a grant past its expire_at can still be in the balance — the
// vendor takes what is left of it some time later, not at expire_at. With no
// day's bucket to split by, the reading is upstream's own: the newest expired
// grants are counted back in, only as far as the balance needs them.
test("a grant past expire_at the balance still holds is counted back (plugins #936)", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  const now = Date.now()
  const iso = (ms) => new Date(ms).toISOString()
  const day = 86_400_000
  startServer({
    "GET /api/web/points/v1/balance": forbidden,
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: { office: { pro_enable: false } } }),
    "GET /api/web/office/v3/setting_info": () => Response.json({ code: 0, data: { available_points: 9623 } }),
    "GET /api/web/points/v1/bills": () =>
      Response.json({
        code: 0,
        data: {
          items: [
            { bill_id: "d4", biz_type: "daily_grant", points: 300, expire_at: iso(now + 5 * day) },
            { bill_id: "d3", biz_type: "daily_grant", points: 300, expire_at: iso(now + 4 * day) },
            { bill_id: "d2", biz_type: "daily_grant", points: 300, expire_at: iso(now - 3_600_000) },
            { bill_id: "d1", biz_type: "daily_grant", points: 300, expire_at: iso(now - 2 * day) },
            { bill_id: "r1", biz_type: "reward_grant", points: 9000 },
          ],
        },
      }),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const u = await hooks.auth.usage(async () => ({ type: "oauth", access: validTok, refresh: "rt1", expires: Date.now() + 3600_000 }))
  expect(u.plan).toBe("Free")
  // d2 (expired an hour ago) is counted back; d1 is not needed and stays out
  expect(u.windows[0]).toMatchObject({
    name: "Credits",
    amount: 277,
    limit: 9900,
    display: "277 / 9900",
    runsOutAt: iso(Date.parse(iso(now + 4 * day))),
    runsOut: 300,
  })
})

// plugins #1030: a balance over every listed grant has no grant total to
// measure spending against, so the highest balance seen is the total, per
// account and per set of grants.
test("a balance a little over every listed grant keeps the Credits window (plugins #936, #1030)", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  let avail = 9965
  const grants = [
    { bill_id: "g6", biz_type: "daily_grant", points: 300, expire_at: "2099-11-17T23:59:59+08:00" },
    { bill_id: "g5", biz_type: "reward_grant", points: 3000 },
    { bill_id: "g4", biz_type: "daily_grant", points: 300, expire_at: "2099-11-15T23:59:59+08:00" },
    { bill_id: "g3", biz_type: "reward_grant", points: 3000 },
    { bill_id: "g2", biz_type: "daily_grant", points: 300, expire_at: "2099-11-14T23:59:59+08:00" },
    { bill_id: "g1", biz_type: "reward_grant", points: 3000 },
  ]
  startServer({
    "GET /api/web/points/v1/balance": forbidden,
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/office/v3/setting_info": () => Response.json({ code: 0, data: { available_points: avail } }),
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: grants } }),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const read = () =>
    hooks.auth.usage(async () => ({ type: "oauth", access: validTok, refresh: "rt1", expires: Date.now() + 3600_000, accountId: "Raccoon-1030" }))
  expect((await read()).windows[0]).toMatchObject({ name: "Credits", amount: 0, limit: 9965, display: "0 / 9965" })
  avail = 9964
  expect((await read()).windows[0]).toMatchObject({ amount: 1, limit: 9965, display: "1 / 9965" })
  avail = 9940
  expect((await read()).windows[0]).toMatchObject({ amount: 25, limit: 9965, display: "25 / 9965" })
  // another account with the same grants is counted on its own
  const other = await hooks.auth.usage(async () => ({ type: "oauth", access: validTok, refresh: "rt1", expires: Date.now() + 3600_000, accountId: "Raccoon-other" }))
  expect(other.windows[0]).toMatchObject({ amount: 0, limit: 9940 })
  // the next day's grant starts the count again
  grants.unshift({ bill_id: "g7", biz_type: "daily_grant", points: 300, expire_at: "2099-11-18T23:59:59+08:00" })
  avail = 10240
  expect((await read()).windows[0]).toMatchObject({ amount: 0, limit: 10240 })
})

// plugins #1182: what was spent read 0 again after every restart, since the
// highest balance seen was kept in memory only.
test("what was spent survives a restart (plugins #1182)", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  let avail = 9965
  const grants = [
    { bill_id: "g2", biz_type: "daily_grant", points: 300, expire_at: "2099-11-17T23:59:59+08:00" },
    { bill_id: "g1", biz_type: "reward_grant", points: 9600 },
  ]
  startServer({
    "GET /api/web/points/v1/balance": () => Response.json({ code: 0, data: { available_points: avail } }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: grants } }),
  })
  const read = async (accountId = "Raccoon-1182") => {
    const hooks = await RaccoonAuthPlugin({ client: {} })
    return hooks.auth.usage(async () => ({ type: "oauth", access: validTok, refresh: "rt1", expires: Date.now() + 3600_000, accountId }))
  }
  expect((await read()).windows[0]).toMatchObject({ amount: 0, limit: 9965 })
  avail = 9940
  expect((await read()).windows[0]).toMatchObject({ amount: 25, limit: 9965 })
  _internal.topBalance.clear() // the host restarts
  expect((await read()).windows[0]).toMatchObject({ amount: 25, limit: 9965, display: "25 / 9965" })
  // another account is still counted on its own
  expect((await read("Raccoon-other")).windows[0]).toMatchObject({ amount: 0, limit: 9940 })
  // a new grant starts the count again, on disk too
  grants.unshift({ bill_id: "g3", biz_type: "daily_grant", points: 300, expire_at: "2099-11-18T23:59:59+08:00" })
  avail = 10240
  expect((await read()).windows[0]).toMatchObject({ amount: 0, limit: 10240 })
  avail = 10230
  _internal.topBalance.clear()
  expect((await read()).windows[0]).toMatchObject({ amount: 10, limit: 10240 })
})

test("an unreadable top-balance file starts from the balance read (plugins #1182)", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  writeFileSync(process.env.RACCOON_TOP_BALANCE_FILE, "{not json")
  startServer({
    "GET /api/web/points/v1/balance": () => Response.json({ code: 0, data: { available_points: 9965 } }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": () =>
      Response.json({ code: 0, data: { items: [{ bill_id: "g1", biz_type: "reward_grant", points: 9900 }] } }),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const u = await hooks.auth.usage(async () => ({ type: "oauth", access: validTok, refresh: "rt1", expires: Date.now() + 3600_000, accountId: "A" }))
  expect(u.windows[0]).toMatchObject({ amount: 0, limit: 9965 })
})

test("a readable balance asks setting_info nothing (plugins #520)", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  let asked = 0
  startServer({
    "GET /api/web/points/v1/balance": () => Response.json({ code: 0, data: { available_points: 500 } }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/office/v3/setting_info": () => {
      asked++
      return Response.json({ code: 0, data: { available_points: 1 } })
    },
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const u = await hooks.auth.usage(async () => ({ type: "oauth", access: validTok, refresh: "rt1", expires: Date.now() + 3600_000 }))
  expect(u.balance).toBe("500 credits")
  expect(asked).toBe(0)
})

test("with neither balance read, usage says the error, not 0 credits (plugins #520)", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  startServer({
    "GET /api/web/points/v1/balance": forbidden,
    "GET /api/web/auth/v1/entitlement_info": forbidden,
    "GET /api/web/office/v3/setting_info": () => Response.json({ code: 0, data: { theme: "light" } }),
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const u = await hooks.auth.usage(async () => ({ type: "oauth", access: validTok, refresh: "rt1", expires: Date.now() + 3600_000 }))
  expect(u.balance).toBeUndefined()
  expect(u.error).toBe("Forbidden")
  expect(u.signIn).toBe("kept")
})

test("an expired balance read is a sign-in to renew, not a setting_info read (plugins #520)", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  let asked = 0
  startServer({
    "GET /api/web/points/v1/balance": () => new Response("unauthorized", { status: 401 }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/office/v3/setting_info": () => {
      asked++
      return Response.json({ code: 0, data: { available_points: 1 } })
    },
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  // a record with no refresh token is not renewed, so the expiry comes back as said
  const u = await hooks.auth.usage(async () => ({ type: "oauth", access: validTok, expires: Date.now() + 3600_000 }))
  expect(u.signIn).toBe("expired")
  expect(asked).toBe(0)
})

test("checkin preserves renewed tokens, claims once, and returns done on second call", async () => {
  const staleTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) - 5 })
  const freshTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  const today = _internal.beijingTodayKey()
  const billItems = []

  startServer({
    "POST /api/web/auth/v1/refresh": () =>
      Response.json({ code: 0, data: { access_token: freshTok, refresh_token: "C2" } }),
    "GET /api/web/office/v3/setting_info": () => {
      if (!billItems.some((b) => b.bill_id === "daily-1")) {
        billItems.push({
          bill_id: "daily-1",
          biz_type: "daily_grant",
          event_name: "每日积分发放",
          points: 300,
          created_at: `${today}T08:00:00+08:00`,
        })
      }
      return Response.json({ code: 0, data: {} })
    },
    "POST /api/web/desktop/v1/login/points/grant": () =>
      Response.json({ code: 0, data: { granted: false } }),
    "GET /api/web/points/v1/bills": () =>
      Response.json({ code: 0, data: { items: billItems } }),
  })

  const saves = []
  let stored = {
    type: "oauth",
    access: staleTok,
    refresh: "C1",
    expires: Date.now() - 5000,
  }
  const client = {
    auth: {
      set: async ({ body }) => {
        saves.push(body)
        stored = body
      },
    },
  }
  const hooks = await RaccoonAuthPlugin({ client })

  const r1 = await hooks.auth.checkin(async () => stored)
  expect(r1).toMatchObject({ outcome: "claimed", credit: 300 })
  expect(saves.at(-1).access).toBe(freshTok)
  expect(saves.at(-1).refresh).toBe("C2")
  expect(saves.at(-1).onboardingSettled).toBe(true)

  const r2 = await hooks.auth.checkin(async () => stored)
  expect(r2).toMatchObject({ outcome: "done" })
})

test("checkin returns failed instead of throwing when upstream errors", async () => {
  const validTok = fakeJwt({ iss: "74350b", exp: Math.floor(Date.now() / 1000) + 3600 })
  startServer({
    "GET /api/web/office/v3/setting_info": () => new Response("unauthorized", { status: 401 }),
    "GET /api/web/points/v1/bills": () => new Response("unauthorized", { status: 401 }),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const r = await hooks.auth.checkin(async () => ({
    type: "oauth",
    access: validTok,
    refresh: "",
    expires: Date.now() + 3600_000,
    onboardingSettled: true,
  }))
  expect(r.outcome).toBe("failed")
})

test("60s renewed cache persists tokens via save without calling /refresh twice", async () => {
  const staleTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) - 5 })
  const freshTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  let refreshCount = 0

  startServer({
    "POST /api/web/auth/v1/refresh": () => {
      refreshCount += 1
      return Response.json({ code: 0, data: { access_token: freshTok, refresh_token: `RT-${refreshCount}` } })
    },
    "GET /api/web/points/v1/balance": () => Response.json({ code: 0, data: { available_points: 300 } }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
  })

  const savesA = []
  const hooksA = await RaccoonAuthPlugin({
    client: { auth: { set: async ({ body }) => savesA.push(body) } },
  })
  const initialAuth = { type: "oauth", access: staleTok, refresh: "RT-0", expires: Date.now() - 5000 }

  // First path renews RT-0 -> RT-1
  const u1 = await hooksA.auth.usage(async () => initialAuth)
  expect(u1.signIn).toBe("renewed")
  expect(refreshCount).toBe(1)
  expect(savesA.at(-1)?.refresh).toBe("RT-1")

  // Second path (e.g. auth.refresh or another caller still holding RT-0 within 60s)
  // must reuse the cached renewal, persist it, and NOT call /refresh a second time.
  const savesB = []
  const hooksB = await RaccoonAuthPlugin({
    client: { auth: { set: async ({ body }) => savesB.push(body) } },
  })
  const refreshed = await hooksB.auth.refresh(initialAuth)
  expect(refreshCount).toBe(1)
  expect(refreshed?.access).toBe(freshTok)
  expect(refreshed?.refresh).toBe("RT-1")
  expect(savesB.at(-1)?.refresh).toBe("RT-1")
})

// A refresh token that answers for another account is the credential having
// moved, not this seat's renewal: taking it would bill this seat to someone
// else and show that account's credits (plugins #166). The old credential
// stays exactly as it was — the seat is not marked expired either, because a
// later attempt can still answer its own account.
test("a renewal that answers another account does not overwrite the seat's credential", async () => {
  const staleTok = fakeJwt({ iss: "74350b", name: "AccountA", exp: Math.floor(Date.now() / 1000) - 5 })
  const otherTok = fakeJwt({ iss: "74350c", name: "AccountB", exp: Math.floor(Date.now() / 1000) + 3600 })
  let refreshCalls = 0
  startServer({
    "POST /api/web/auth/v1/refresh": () => {
      refreshCalls += 1
      return Response.json({ code: 0, data: { access_token: otherTok, refresh_token: "X2" } })
    },
  })

  const saves = []
  const hooks = await RaccoonAuthPlugin({ client: { auth: { set: async ({ body }) => saves.push(body) } } })
  const seat = {
    type: "oauth",
    access: staleTok,
    refresh: "X1",
    expires: Date.now() - 5000,
    uid: "7615755",
  }

  let err = null
  try {
    await hooks.auth.refresh(seat)
  } catch (e) {
    err = e
  }
  expect(refreshCalls).toBe(1)
  expect(err?.message).toContain("不同账号")
  expect(err?.signIn).toBe("kept")
  expect(saves).toEqual([])
})

test("loader refreshes on 401, strips x-api-key, rewrites split SSE stream, and passes 402 through", async () => {
  const tok1 = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  const tok2 = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 7200 })
  const seenHeaders = []
  let chatCalls = 0

  startServer({
    "POST /api/web/auth/v1/refresh": () =>
      Response.json({ code: 0, data: { access_token: tok2, refresh_token: "R2" } }),
    "POST /api/web/llm/v2/chat/completions": async (req) => {
      chatCalls += 1
      seenHeaders.push({
        auth: req.headers.get("authorization"),
        apiKey: req.headers.get("x-api-key"),
      })
      if (chatCalls === 1) {
        return Response.json({ code: 200003, message: "authorization_verify_error" }, { status: 401 })
      }
      if (chatCalls === 2) {
        const enc = new TextEncoder()
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(enc.encode('data: {"id":"1","model":"internal-m"'))
            controller.enqueue(enc.encode(',"choices":[{"delta":{"content":"ok"}}]}\r\n\r\ndata: [DONE]\r\n\r\n'))
            controller.close()
          },
        })
        return new Response(stream, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        })
      }
      return Response.json({ error: { message: "insufficient quota" } }, { status: 402 })
    },
  })

  let stored = { type: "oauth", access: tok1, refresh: "R1", expires: Date.now() + 3600_000 }
  const hooks = await RaccoonAuthPlugin({
    client: {
      auth: {
        set: async ({ body }) => {
          stored = body
        },
      },
    },
  })
  const loaded = await hooks.auth.loader(async () => stored)

  const res = await loaded.fetch(`${ loaded.baseURL }/chat/completions`, {
    method: "POST",
    headers: { "x-api-key": "should-be-dropped", "content-type": "application/json" },
    body: JSON.stringify({ model: "sn-kimi-k3", messages: [{ role: "user", content: "hi" }], stream: true }),
  })
  expect(res.status).toBe(200)
  expect(res.headers.get("x-magpie-sign-in")).toBe("renewed")
  expect(seenHeaders[0]).toEqual({ auth: `Bearer ${tok1}`, apiKey: null })
  expect(seenHeaders[1]).toEqual({ auth: `Bearer ${tok2}`, apiKey: null })
  const text = await res.text()
  expect(text).toContain('"model":"sn-kimi-k3"')
  expect(text).toContain("data: [DONE]")

  const res402 = await loaded.fetch(`${ loaded.baseURL }/chat/completions`, {
    method: "POST",
    body: JSON.stringify({ model: "sn-kimi-k3", messages: [] }),
  })
  expect(res402.status).toBe(402)
  expect(res402.headers.get("x-magpie-sign-in")).toBe("kept")
})

// The request shape the desktop app asks with rides on one magpie switch
// (extras.mjs's WIRE_SWITCH), off by default. This is the magpie side of it:
// input.magpie.option(provider, key), as host.js's optionValue answers.
const shaped = (on = true) => ({ magpie: { option: (provider, key) => on && provider === "raccoon" && key === raccoonExtras.WIRE_SWITCH } })

test("the vendor is asked with the SDK's User-Agent, over the one magpie sends", async () => {
  // magpie sends `magpie/<version>` on every request a plugin's fetch makes,
  // and a plugin can't unset it from the provider's side (a plugin's provider
  // has an Account, so provider.PassesUserAgent is false, and its
  // Account.sign is a no-op, so a `user-agent=agent` or a header can't reach
  // it). So the plugin puts its own on here, as the desktop app does.
  const tok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  const seen = []
  startServer({
    "POST /api/web/llm/v2/chat/completions": (req) => {
      seen.push({
        ua: req.headers.get("user-agent"),
        accept: req.headers.get("accept"),
        contentType: req.headers.get("content-type"),
      })
      return Response.json({ id: "1", model: "sn-kimi-k3", choices: [{ message: { role: "assistant", content: "ok" } }] })
    },
  })

  const stored = { type: "oauth", access: tok, refresh: "R1", expires: Date.now() + 3600_000 }
  const hooks = await RaccoonAuthPlugin({ client: {}, ...shaped() })
  const loaded = await hooks.auth.loader(async () => stored)
  const res = await loaded.fetch(`${loaded.baseURL}/chat/completions`, {
    method: "POST",
    // what magpie's pluginFetch hands in: lowercased headers, magpie's own UA
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "user-agent": "magpie/dev",
      "x-api-key": "raccoon",
    },
    body: JSON.stringify({ model: "sn-kimi-k3", messages: [{ role: "user", content: "hi" }] }),
  })

  expect(res.status).toBe(200)
  expect(seen[0].ua).toBe("AsyncOpenAI/Python 2.8.0")
  // and the three it always sets still win over what magpie sent
  expect(seen[0].accept).toBe("*/*")
  expect(seen[0].contentType).toBe("application/json")
})

test("RACCOON_USER_AGENT overrides the User-Agent the vendor is asked with", async () => {
  const tok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  const seen = []
  startServer({
    "POST /api/web/llm/v2/chat/completions": (req) => {
      seen.push(req.headers.get("user-agent"))
      return Response.json({ id: "1", model: "sn-kimi-k3", choices: [] })
    },
  })
  const stored = { type: "oauth", access: tok, refresh: "R1", expires: Date.now() + 3600_000 }
  const hooks = await RaccoonAuthPlugin({ client: {}, ...shaped() })
  const loaded = await hooks.auth.loader(async () => stored)
  const ask = () =>
    loaded.fetch(`${loaded.baseURL}/chat/completions`, {
      method: "POST",
      headers: { "user-agent": "magpie/dev" },
      body: JSON.stringify({ model: "sn-kimi-k3", messages: [] }),
    })

  try {
    expect(raccoonExtras.userAgent()).toBe("AsyncOpenAI/Python 2.8.0")
    process.env.RACCOON_USER_AGENT = "MyClient/9.9"
    expect(raccoonExtras.userAgent()).toBe("MyClient/9.9")
    await ask()
    expect(seen[0]).toBe("MyClient/9.9")
    // "" hands the request back to magpie's own User-Agent, for a vendor that
    // wants the magpie one
    process.env.RACCOON_USER_AGENT = ""
    expect(raccoonExtras.userAgent()).toBe("")
    await ask()
    expect(seen[1]).toBe("magpie/dev")
  } finally {
    delete process.env.RACCOON_USER_AGENT
  }
})

test("desktop sign-in marks expired when desktop app switches to another account", async () => {
  tempDir = mkdtempSync(join(tmpdir(), "raccoon-test-"))
  process.env.RACCOON_BOX_AGENT_CONFIG_DIR = tempDir
  const authFile = join(tempDir, "auth.json")
  const otherUserTok = fakeJwt({ iss: "888888", name: "OtherUser", exp: Math.floor(Date.now() / 1000) + 3600 })
  writeFileSync(authFile, JSON.stringify({ access_token: otherUserTok, refresh_token: "D1" }))

  const hooks = await RaccoonAuthPlugin({ client: {} })
  const u = await hooks.auth.usage(async () => ({
    type: "oauth",
    source: "desktop",
    uid: "7615755",
    accountId: "RaccoonMason",
  }))
  expect(u.signIn).toBe("expired")
  expect(u.error).toContain("切换为其他账号")
})

// The desktop app is signed in to one account at a time: a seat added for the
// first account must keep its own token after the app switched to the second,
// instead of being expired or answered with the second account's token
// (plugins #166: the seat was billed to the wrong account, silently).
test("a desktop seat keeps its own account after the app switches to another", async () => {
  tempDir = mkdtempSync(join(tmpdir(), "raccoon-test-"))
  process.env.RACCOON_BOX_AGENT_CONFIG_DIR = tempDir
  const authFile = join(tempDir, "auth.json")
  const aTok = fakeJwt({ iss: "74350b", name: "AccountA", exp: Math.floor(Date.now() / 1000) + 3600 })
  const bTok = fakeJwt({ iss: "888888", name: "AccountB", exp: Math.floor(Date.now() / 1000) + 3600 })
  const seen = []
  writeFileSync(authFile, JSON.stringify({ access_token: aTok, refresh_token: "D1" }))

  const hooks = await RaccoonAuthPlugin({ client: {} })
  startServer({
    "GET /api/web/points/v1/balance": () => Response.json({ code: 0, data: { available_points: 300 } }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
    "POST /api/web/llm/v2/chat/completions": (req) => {
      seen.push(req.headers.get("authorization"))
      return Response.json({ code: 0, data: {} })
    },
  })
  const seatA = await (await hooks.auth.methods[1].authorize()).callback()
  expect(seatA).toMatchObject({ type: "success", source: "desktop", uid: "7615755", accountId: "AccountA" })
  expect(seatA.access).toBe(aTok) // the seat's own record, not "" as before

  // the app signs in to the second account: auth.json is overwritten
  writeFileSync(authFile, JSON.stringify({ access_token: bTok, refresh_token: "D2" }))
  let stored = seatA
  const client = { auth: { set: async ({ body }) => { stored = body } } }
  const hooks2 = await RaccoonAuthPlugin({ client })
  const u = await hooks2.auth.usage(async () => ({ ...stored, type: "oauth" }))
  expect(u.signIn).toBe("kept")
  expect(u.user).toBe("AccountA")
  expect(u.balance).toBe("300 credits")

  // and its own token is spent on requests, not the app's current one
  const loaded = await hooks2.auth.loader(async () => ({ ...stored, type: "oauth" }))
  await loaded.fetch(`${loaded.baseURL}/chat/completions`, { method: "POST", body: "{}" })
  expect(seen).toEqual([`Bearer ${aTok}`])
})

// The desktop app signs in to one account at a time, and signing in to the
// second revokes the first account's session on the vendor's side (#166,
// measured on a real pair of accounts): the first seat's token is answered
// 401 / 200003 by the credits and check-in endpoints, and 404 by refresh, its
// exp notwithstanding. The seat must then ask to be signed in again, and must
// never fall back to the account the app holds now.
test("a desktop seat asks to sign in again once the vendor revokes its token", async () => {
  tempDir = mkdtempSync(join(tmpdir(), "raccoon-test-"))
  process.env.RACCOON_BOX_AGENT_CONFIG_DIR = tempDir
  const authFile = join(tempDir, "auth.json")
  const aTok = fakeJwt({ iss: "74350b", name: "AccountA", exp: Math.floor(Date.now() / 1000) + 3600 })
  const bTok = fakeJwt({ iss: "888888", name: "AccountB", exp: Math.floor(Date.now() / 1000) + 3600 })
  writeFileSync(authFile, JSON.stringify({ access_token: aTok, refresh_token: "D1" }))
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const seatA = await (await hooks.auth.methods[1].authorize()).callback()

  // the app signs in to the second account, and the vendor revokes the first
  writeFileSync(authFile, JSON.stringify({ access_token: bTok, refresh_token: "D2" }))
  const seen = []
  startServer({
    // what the vendor answers a revoked token with, on every endpoint
    "GET /api/web/points/v1/balance": () =>
      Response.json({ code: 200003, message: "authorization_verify_error" }, { status: 401 }),
    "GET /api/web/auth/v1/entitlement_info": () =>
      Response.json({ code: 200003, message: "authorization_verify_error" }, { status: 401 }),
    "GET /api/web/points/v1/bills": () =>
      Response.json({ code: 200003, message: "authorization_verify_error" }, { status: 401 }),
    "POST /api/web/llm/v2/chat/completions": (req) => {
      seen.push(req.headers.get("authorization"))
      return Response.json({ code: 200003, message: "authorization_verify_error" }, { status: 401 })
    },
  })

  const u = await hooks.auth.usage(async () => ({ ...seatA, type: "oauth" }))
  expect(u.signIn).toBe("expired")
  expect(u.error).toContain("authorization_verify_error")

  const loaded = await hooks.auth.loader(async () => ({ ...seatA, type: "oauth" }))
  const res = await loaded.fetch(`${loaded.baseURL}/chat/completions`, { method: "POST", body: "{}" })
  expect(res.status).toBe(401)
  expect(res.headers.get("x-magpie-sign-in")).toBe("expired")
  // the app's account is never spent for this seat
  expect(seen).toEqual([`Bearer ${aTok}`])
})

test("a desktop seat asks to sign in again once its own token expires", async () => {
  tempDir = mkdtempSync(join(tmpdir(), "raccoon-test-"))
  process.env.RACCOON_BOX_AGENT_CONFIG_DIR = tempDir
  const authFile = join(tempDir, "auth.json")
  const aTok = fakeJwt({ iss: "74350b", name: "AccountA", exp: Math.floor(Date.now() / 1000) + 3600 })
  const bTok = fakeJwt({ iss: "888888", name: "AccountB", exp: Math.floor(Date.now() / 1000) + 3600 })
  writeFileSync(authFile, JSON.stringify({ access_token: aTok, refresh_token: "D1" }))
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const seatA = await (await hooks.auth.methods[1].authorize()).callback()

  // the app switched, and the seat's own token has since ended
  writeFileSync(authFile, JSON.stringify({ access_token: bTok, refresh_token: "D2" }))
  const u = await hooks.auth.usage(async () => ({ ...seatA, type: "oauth", access: aTok, expires: Date.now() - 60_000 }))
  expect(u.signIn).toBe("expired")
  expect(u.error).toContain("切换为其他账号")
})

test("a uid-less desktop seat takes the app's newer token for the same account (review #486, 2)", async () => {
  tempDir = mkdtempSync(join(tmpdir(), "raccoon-test-"))
  process.env.RACCOON_BOX_AGENT_CONFIG_DIR = tempDir
  const authFile = join(tempDir, "auth.json")
  const noUid = fakeJwt({ name: "NoUid", exp: Math.floor(Date.now() / 1000) + 3600 })
  writeFileSync(authFile, JSON.stringify({ access_token: noUid, refresh_token: "D1" }))
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const seat = await (await hooks.auth.methods[1].authorize()).callback()
  expect(seat.uid).toBe("")
  // the same account (same name); the app now holds a newer token
  const newer = fakeJwt({ name: "NoUid", exp: Math.floor(Date.now() / 1000) + 7200 })
  writeFileSync(authFile, JSON.stringify({ access_token: newer, refresh_token: "D2" }))
  startServer({
    "GET /api/web/points/v1/balance": () => Response.json({ code: 0, data: { available_points: 321 } }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
  })
  const u = await hooks.auth.usage(async () => ({ ...seat, type: "oauth" }))
  expect(u.signIn).toBe("kept")
  expect(u.balance).toBe("321 credits")
})

test("a desktop seat never takes the app's account when its own uid is unknown", async () => {
  tempDir = mkdtempSync(join(tmpdir(), "raccoon-test-"))
  process.env.RACCOON_BOX_AGENT_CONFIG_DIR = tempDir
  const authFile = join(tempDir, "auth.json")
  // a token whose uid cannot be read: the seat names no account it can prove
  const noUid = fakeJwt({ name: "NoUid", exp: Math.floor(Date.now() / 1000) + 3600 })
  const otherTok = fakeJwt({ iss: "888888", name: "OtherUser", exp: Math.floor(Date.now() / 1000) + 3600 })
  writeFileSync(authFile, JSON.stringify({ access_token: noUid, refresh_token: "D1" }))
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const seat = await (await hooks.auth.methods[1].authorize()).callback()
  expect(seat.uid).toBe("")

  writeFileSync(authFile, JSON.stringify({ access_token: otherTok, refresh_token: "D2" }))
  startServer({
    "GET /api/web/points/v1/balance": () => Response.json({ code: 0, data: { available_points: 123 } }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
  })
  const u = await hooks.auth.usage(async () => ({ ...seat, type: "oauth" }))
  expect(u.signIn).toBe("kept")
  expect(u.user).toBe("NoUid")
  expect(u.balance).toBe("123 credits")
})

// The seat names an account (its uid), and the app now holds a token whose uid
// cannot be read at all. That token is not the seat's account: the seat keeps
// its own, rather than being answered with credentials it cannot be shown to
// own (plugins #166, the "kept / user=B with B's Bearer" case).
test("a desktop seat with a uid is not handed a uid-less app token", async () => {
  tempDir = mkdtempSync(join(tmpdir(), "raccoon-test-"))
  process.env.RACCOON_BOX_AGENT_CONFIG_DIR = tempDir
  const authFile = join(tempDir, "auth.json")
  const aTok = fakeJwt({ iss: "74350b", name: "AccountA", exp: Math.floor(Date.now() / 1000) + 3600 })
  // the app signed in to an account whose token carries no readable uid
  const noUidTok = fakeJwt({ name: "AccountB", exp: Math.floor(Date.now() / 1000) + 3600 })
  writeFileSync(authFile, JSON.stringify({ access_token: aTok, refresh_token: "D1" }))
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const seat = await (await hooks.auth.methods[1].authorize()).callback()
  expect(seat.uid).toBe("7615755")

  writeFileSync(authFile, JSON.stringify({ access_token: noUidTok, refresh_token: "D2" }))
  const seen = []
  startServer({
    "GET /api/web/points/v1/balance": () => Response.json({ code: 0, data: { available_points: 77 } }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
    "POST /api/web/llm/v2/chat/completions": (req) => {
      seen.push(req.headers.get("authorization"))
      return Response.json({ code: 0, data: {} })
    },
  })
  const u = await hooks.auth.usage(async () => ({ ...seat, type: "oauth" }))
  expect(u.signIn).toBe("kept")
  expect(u.user).toBe("AccountA")
  expect(u.balance).toBe("77 credits")

  const loaded = await hooks.auth.loader(async () => ({ ...seat, type: "oauth" }))
  await loaded.fetch(`${loaded.baseURL}/chat/completions`, { method: "POST", body: "{}" })
  expect(seen).toEqual([`Bearer ${aTok}`]) // the app's token is never spent
})

test("a desktop seat takes the app's newer token for its own account", async () => {
  tempDir = mkdtempSync(join(tmpdir(), "raccoon-test-"))
  process.env.RACCOON_BOX_AGENT_CONFIG_DIR = tempDir
  const authFile = join(tempDir, "auth.json")
  const oldTok = fakeJwt({ iss: "74350b", name: "AccountA", exp: Math.floor(Date.now() / 1000) + 3600 })
  const newTok = fakeJwt({ iss: "74350b", name: "AccountA", exp: Math.floor(Date.now() / 1000) + 7200 })
  writeFileSync(authFile, JSON.stringify({ access_token: oldTok, refresh_token: "D1" }))
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const seat = await (await hooks.auth.methods[1].authorize()).callback()

  // the app refreshed its own token while the seat was idle: same account,
  // newer token, and the seat's record is updated to it
  writeFileSync(authFile, JSON.stringify({ access_token: newTok, refresh_token: "D1" }))
  const saves = []
  const client = { auth: { set: async ({ body }) => { saves.push(body) } } }
  const hooks2 = await RaccoonAuthPlugin({ client })
  const seen = []
  startServer({
    "GET /api/web/points/v1/balance": () => Response.json({ code: 0, data: { available_points: 42 } }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
    "POST /api/web/llm/v2/chat/completions": (req) => {
      seen.push(req.headers.get("authorization"))
      return Response.json({ code: 0, data: {} })
    },
  })
  const loaded = await hooks2.auth.loader(async () => ({ ...seat, type: "oauth" }))
  await loaded.fetch(`${loaded.baseURL}/chat/completions`, { method: "POST", body: "{}" })
  expect(seen).toEqual([`Bearer ${newTok}`])
  expect(saves.at(-1)).toMatchObject({ access: newTok, source: "desktop" })
})
test("renewToken cache hit inside 60s invokes save with merged tokens", async () => {
  const staleTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) - 5 })
  const freshTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  let refreshCalls = 0

  startServer({
    "POST /api/web/auth/v1/refresh": () => {
      refreshCalls += 1
      return Response.json({ code: 0, data: { access_token: freshTok, refresh_token: "RT-NEW" } })
    },
  })

  const saves1 = []
  const a1 = { access: staleTok, refresh: "RT-COMMON", expires: Date.now() - 5000 }
  const r1 = await _internal.renewToken(a1, async (s) => saves1.push(s))
  expect(refreshCalls).toBe(1)
  expect(saves1.length).toBe(1)
  expect(r1.refresh).toBe("RT-NEW")

  const saves2 = []
  const a2 = { access: staleTok, refresh: "RT-COMMON", expires: Date.now() - 5000, extra: "preserved" }
  const r2 = await _internal.renewToken(a2, async (s) => saves2.push(s))
  expect(refreshCalls).toBe(1)
  expect(saves2.length).toBe(1)
  expect(saves2[0]).toMatchObject({ access: freshTok, refresh: "RT-NEW", extra: "preserved" })
  expect(r2).toMatchObject({ access: freshTok, refresh: "RT-NEW", extra: "preserved" })
})

test("checkin returns done instead of claimed when before-snapshot bills fail", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  const today = _internal.beijingTodayKey()
  let billCalls = 0

  startServer({
    "GET /api/web/office/v3/setting_info": () =>
      Response.json({
        code: 0,
        data: { point_grant_popups: { points: 300 } },
      }),
    "GET /api/web/points/v1/bills": () => {
      billCalls += 1
      if (billCalls === 1) {
        // First snapshot fails
        return new Response("gateway timeout", { status: 504 })
      }
      return Response.json({
        code: 0,
        data: {
          items: [
            { bill_id: "b1", biz_type: "daily_grant", points: 300, created_at: `${today}T08:00:00+08:00` },
          ],
        },
      })
    },
  })

  const hooks = await RaccoonAuthPlugin({ client: {} })
  const res = await hooks.auth.checkin(async () => ({
    type: "oauth",
    access: validTok,
    refresh: "",
    expires: Date.now() + 3600_000,
    onboardingSettled: true,
  }))
  expect(res.outcome).toBe("done")
})

test("billKey does not depend on list index when new bills are prepended", () => {
  const itemOld = { created_at: "2026-10-12T08:00:00+08:00", points: 300, event_name: "每日积分发放" }
  const key1 = _internal.billKey(itemOld)
  const itemNew = { created_at: "2026-10-12T09:00:00+08:00", points: 100, event_name: "补充积分" }
  const key2 = _internal.billKey(itemOld)
  expect(key1).toBe(key2)
  expect(_internal.billKey(itemNew)).not.toBe(key1)
})

test("desktop checkin requests onboarding grant only once across runs", async () => {
  tempDir = mkdtempSync(join(tmpdir(), "raccoon-test-"))
  process.env.RACCOON_BOX_AGENT_CONFIG_DIR = tempDir
  const authFile = join(tempDir, "auth.json")
  const deskTok = fakeJwt({ iss: "74350b", name: "DeskUser", exp: Math.floor(Date.now() / 1000) + 3600 })
  writeFileSync(authFile, JSON.stringify({ access_token: deskTok, refresh_token: "D1" }))
  _internal.desktopOnboardingSettled.clear()

  let grantCalls = 0
  startServer({
    "POST /api/web/desktop/v1/login/points/grant": () => {
      grantCalls += 1
      return Response.json({ code: 0, data: { granted: false } })
    },
    "GET /api/web/office/v3/setting_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
  })

  const hooks = await RaccoonAuthPlugin({ client: {} })
  const authInput = { type: "oauth", source: "desktop", uid: "7615755" }

  await hooks.auth.checkin(async () => authInput)
  expect(grantCalls).toBe(1)

  await hooks.auth.checkin(async () => authInput)
  expect(grantCalls).toBe(1) // Second call must NOT POST onboarding grant again
})

test("failed onboarding grant (500) is not marked settled and retries on next checkin", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  _internal.desktopOnboardingSettled.clear()
  let grantCalls = 0

  startServer({
    "POST /api/web/desktop/v1/login/points/grant": () => {
      grantCalls += 1
      if (grantCalls === 1) {
        return new Response("internal server error", { status: 500 })
      }
      if (grantCalls === 2) {
        return Response.json({ code: 0, data: {} })
      }
      return Response.json({ code: 0, data: { granted: true, popup: { points: 3000 } } })
    },
    "GET /api/web/office/v3/setting_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
  })

  // 1. Browser sign-in: 500 on first try must NOT save onboardingSettled: true
  const saves = []
  let browserStored = { type: "oauth", access: validTok, refresh: "R1", expires: Date.now() + 3600_000 }
  const hooks = await RaccoonAuthPlugin({
    client: {
      auth: {
        set: async ({ body }) => {
          saves.push(body)
          browserStored = body
        },
      },
    },
  })

  const r1 = await hooks.auth.checkin(async () => browserStored)
  expect(r1.outcome).toBe("done")
  expect(grantCalls).toBe(1)
  expect(saves.length).toBe(0)
  expect(browserStored.onboardingSettled).toBeUndefined()

  // 2. Desktop sign-in: 500 on try #2 must NOT add to desktopOnboardingSettled
  tempDir = mkdtempSync(join(tmpdir(), "raccoon-test-"))
  process.env.RACCOON_BOX_AGENT_CONFIG_DIR = tempDir
  writeFileSync(join(tempDir, "auth.json"), JSON.stringify({ access_token: validTok, refresh_token: "D1" }))
  const deskAuth = { type: "oauth", source: "desktop", uid: "7615755", access: validTok, expires: Date.now() + 3600_000 }

  const r2 = await hooks.auth.checkin(async () => deskAuth)
  expect(r2.outcome).toBe("done")
  expect(grantCalls).toBe(2)
  expect(_internal.desktopOnboardingSettled.has("7615755")).toBe(false)

  // 3. Next browser checkin succeeds (200 granted: true) -> claims +3000 and saves onboardingSettled: true
  const r3 = await hooks.auth.checkin(async () => browserStored)
  expect(r3).toMatchObject({ outcome: "claimed", credit: 3000 })
  expect(grantCalls).toBe(3)
  expect(browserStored.onboardingSettled).toBe(true)

  // 4. Next desktop checkin succeeds -> claims +3000 and marks desktopOnboardingSettled
  const r4 = await hooks.auth.checkin(async () => deskAuth)
  expect(r4).toMatchObject({ outcome: "claimed", credit: 3000 })
  expect(grantCalls).toBe(4)
  expect(_internal.desktopOnboardingSettled.has("7615755")).toBe(true)
})

test("checkin reports claimed onboarding grant when before-snapshot fails, and sums daily + onboarding without double-counting", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  const today = _internal.beijingTodayKey()
  let scenario = "snapshot-fails"
  let billCallInScenario = 0

  startServer({
    "GET /api/web/office/v3/setting_info": () => Response.json({ code: 0, data: {} }),
    "POST /api/web/desktop/v1/login/points/grant": () =>
      Response.json({ code: 0, data: { granted: true, popup: { points: 3000 } } }),
    "GET /api/web/points/v1/bills": () => {
      billCallInScenario += 1
      if (scenario === "snapshot-fails") {
        return new Response("bad gateway", { status: 502 })
      }
      if (billCallInScenario === 1) {
        return Response.json({ code: 0, data: { items: [] } })
      }
      if (scenario === "both-land-no-reward-bill") {
        return Response.json({
          code: 0,
          data: {
            items: [
              { bill_id: "d1", biz_type: "daily_grant", event_name: "每日积分发放", points: 300, created_at: `${today}T08:00:00+08:00` },
            ],
          },
        })
      }
      return Response.json({
        code: 0,
        data: {
          items: [
            { bill_id: "d1", biz_type: "daily_grant", event_name: "每日积分发放", points: 300, created_at: `${today}T08:00:00+08:00` },
            { bill_id: "r1", biz_type: "reward_grant", event_name: "新人礼", points: 3000, created_at: `${today}T08:00:01+08:00` },
          ],
        },
      })
    },
  })

  const hooks = await RaccoonAuthPlugin({ client: {} })

  // Sub-case 1: before-snapshot fails, but onboarding grant succeeded (+3000)
  const res1 = await hooks.auth.checkin(async () => ({
    type: "oauth",
    access: validTok,
    refresh: "R1",
    expires: Date.now() + 3600_000,
  }))
  expect(res1).toMatchObject({ outcome: "claimed", credit: 3000 })

  // Sub-case 2: both daily (+300) and onboarding (+3000) land, and bills only has daily_grant -> sum is 3300
  scenario = "both-land-no-reward-bill"
  billCallInScenario = 0
  const res2 = await hooks.auth.checkin(async () => ({
    type: "oauth",
    access: validTok,
    refresh: "R1",
    expires: Date.now() + 3600_000,
  }))
  expect(res2).toMatchObject({ outcome: "claimed", credit: 3300 })

  // Sub-case 3: bills already includes the new reward_grant (+3000) -> no double count (still 3300)
  scenario = "both-land-with-reward-bill"
  billCallInScenario = 0
  const res3 = await hooks.auth.checkin(async () => ({
    type: "oauth",
    access: validTok,
    refresh: "R1",
    expires: Date.now() + 3600_000,
  }))
  expect(res3).toMatchObject({ outcome: "claimed", credit: 3300 })
})

// The bills list is written behind the grant, so the day it lags the popup is
// the only sign the grant fired. Reporting "done" on that answer said a paid
// day was unpaid (Buddy reads the same two flags for the same reason,
// providers/xiaohuanxiong/quota.py:181-214). It is counted once a day: the
// flag stays in the answer, and a second call that day must not pay it twice.
test("setting_info popup without a new bill reports claimed, once per day", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  startServer({
    "GET /api/web/office/v3/setting_info": () =>
      Response.json({
        code: 0,
        data: {
          point_grant_popups: { points: 300 },
          point_grant_toast: { points: 300 },
        },
      }),
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
  })

  const hooks = await RaccoonAuthPlugin({ client: {} })
  const authObj = {
    type: "oauth",
    access: validTok,
    refresh: "R1",
    expires: Date.now() + 3600_000,
    onboardingSettled: true,
  }
  const res = await hooks.auth.checkin(async () => authObj)
  expect(res).toMatchObject({ outcome: "claimed", credit: 300 })

  // same day, same account: the flag is still there but already counted
  const again = await hooks.auth.checkin(async () => authObj)
  expect(again.outcome).toBe("done")
})

test("a bill that lands after the trigger wins over the popup, and the popup is not added to it", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  const today = _internal.beijingTodayKey()
  const billItems = []
  startServer({
    "GET /api/web/office/v3/setting_info": () => {
      if (!billItems.length) {
        billItems.push({
          bill_id: "daily-1",
          biz_type: "daily_grant",
          event_name: "每日积分发放",
          points: 300,
          created_at: `${today}T08:00:00+08:00`,
        })
      }
      return Response.json({ code: 0, data: { point_grant_popups: { points: 300 } } })
    },
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: billItems } }),
  })

  const hooks = await RaccoonAuthPlugin({ client: {} })
  const res = await hooks.auth.checkin(async () => ({
    type: "oauth",
    access: validTok,
    refresh: "R1",
    expires: Date.now() + 3600_000,
    onboardingSettled: true,
  }))
  expect(res).toMatchObject({ outcome: "claimed", credit: 300 })
})

test("the check-in rechecks the bills when the first read shows nothing new", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  const today = _internal.beijingTodayKey()
  let reads = 0
  startServer({
    // popup absent: the only evidence is the bill, which lands a read late
    "GET /api/web/office/v3/setting_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": () => {
      reads += 1
      // 1 = before-snapshot, 2 = first recheck (empty), 3 = recheck
      const items =
        reads >= 3
          ? [
              {
                bill_id: "daily-1",
                biz_type: "daily_grant",
                event_name: "每日积分发放",
                points: 300,
                created_at: `${today}T08:00:00+08:00`,
              },
            ]
          : []
      return Response.json({ code: 0, data: { items } })
    },
  })

  const hooks = await RaccoonAuthPlugin({ client: {} })
  const res = await hooks.auth.checkin(async () => ({
    type: "oauth",
    access: validTok,
    refresh: "R1",
    expires: Date.now() + 3600_000,
    onboardingSettled: true,
  }))
  expect(res).toMatchObject({ outcome: "claimed", credit: 300 })
  expect(reads).toBeGreaterThanOrEqual(3)
})

test("two check-ins for the same account at once claim the grant once", async () => {
  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  let grantCalls = 0
  let settingCalls = 0
  startServer({
    "POST /api/web/desktop/v1/login/points/grant": () => {
      grantCalls += 1
      return Response.json({ code: 0, data: { granted: true, popup: { points: 3000 } } })
    },
    "GET /api/web/office/v3/setting_info": () => {
      settingCalls += 1
      return Response.json({ code: 0, data: {} })
    },
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
  })

  const hooks = await RaccoonAuthPlugin({ client: {} })
  const authObj = {
    type: "oauth",
    access: validTok,
    refresh: "R1",
    expires: Date.now() + 3600_000,
  }
  // the host can deliver one user action twice: a body-cap refit, a token-field
  // retry and any 404 are all re-sends (internal/gateway/fallback.go:1766)
  const [a, b] = await Promise.all([hooks.auth.checkin(async () => authObj), hooks.auth.checkin(async () => authObj)])
  expect(settingCalls).toBe(1)
  expect(grantCalls).toBe(1)
  expect(a).toEqual(b)
})

test("X-Client-Platform header derives desktop-mac on darwin and desktop-windows otherwise", async () => {
  expect(_internal.desktopPlatform("darwin")).toBe("desktop-mac")
  expect(_internal.desktopPlatform("win32")).toBe("desktop-windows")
  expect(_internal.desktopPlatform("linux")).toBe("desktop-windows")

  const validTok = fakeJwt({ iss: "74350b", name: "Mason", exp: Math.floor(Date.now() / 1000) + 3600 })
  const seenPlatforms = []
  startServer({
    "GET /api/web/office/v3/setting_info": (req) => {
      seenPlatforms.push(req.headers.get("x-client-platform"))
      return Response.json({ code: 0, data: {} })
    },
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
  })

  const origDesc = Object.getOwnPropertyDescriptor(process, "platform")
  try {
    const hooks = await RaccoonAuthPlugin({ client: {} })
    const authObj = { type: "oauth", access: validTok, refresh: "R1", expires: Date.now() + 3600_000, onboardingSettled: true }

    Object.defineProperty(process, "platform", { value: "darwin", configurable: true })
    await hooks.auth.checkin(async () => authObj)

    Object.defineProperty(process, "platform", { value: "win32", configurable: true })
    await hooks.auth.checkin(async () => authObj)

    expect(seenPlatforms).toEqual(["desktop-mac", "desktop-windows"])
  } finally {
    if (origDesc) Object.defineProperty(process, "platform", origDesc)
  }
})

test("a 0.1.4-style record keeps its accountId on renewal and shows the phone (review #486, 3)", async () => {
  tempDir = mkdtempSync(join(tmpdir(), "raccoon-test-"))
  process.env.RACCOON_BOX_AGENT_CONFIG_DIR = tempDir
  startServer({
    "POST /api/web/auth/v1/refresh": () =>
      Response.json({ code: 0, data: { access_token: "new-tok", refresh_token: "rt-new", expires_in: 86400 } }),
    "/api/web/auth/v1/user_info": () => Response.json({ code: 0, data: { phone: "13800138000", name: "RaccoonBenjamin" } }),
    "GET /api/web/points/v1/balance": () => Response.json({ code: 0, data: { available_points: 100 } }),
    "GET /api/web/auth/v1/entitlement_info": () => Response.json({ code: 0, data: {} }),
    "GET /api/web/points/v1/bills": () => Response.json({ code: 0, data: { items: [] } }),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const old = {
    type: "oauth",
    access: "old-tok",
    refresh: "rt-old",
    expires: Date.now() + 1_000,
    accountId: "Raccoon-pu-abc123",
    uid: "7615755",
  }
  const renewed = await hooks.auth.refresh(old)
  // the identity does not move: a renewal gives no accountId
  expect(renewed.accountId).toBeUndefined()
  expect(renewed.cardName).toBe("138****8000")
  const u = await hooks.auth.usage(async () => ({ ...old, ...renewed, access: "new-tok", expires: Date.now() + 86_400_000 }))
  expect(u.user).toBe("138****8000")
})

test("a desktop seat's refresh gives nothing, even when user_info answers a phone (review #486, 2)", async () => {
  startServer({
    "/api/web/auth/v1/user_info": () => Response.json({ code: 0, data: { phone: "13800138000" } }),
  })
  const hooks = await RaccoonAuthPlugin({ client: {} })
  const got = await hooks.auth.refresh({
    type: "oauth",
    source: "desktop",
    access: "tok-desktop",
    refresh: "D1",
    expires: Date.now() + 1_000,
  })
  expect(got).toBeUndefined()
})

// ---- How often the vendor's non-chat endpoints are read ----------------------
// magpie asks for an account's allowance on clocks of its own (routing once a
// minute while chat flows, the tray every few minutes, the Usage page while it
// is open) and hands the hook no sign of which one asked. These tests hold the
// plugin to what it can do about that: answer from a young reading, keep a
// failure for a moment, and tell magpie when its check-in stops being true.

test("nextBeijingMidnight is the vendor's day turning, not ours", async () => {
  // 2026-11-06T10:00:00+08:00
  const at = Date.UTC(2026, 10, 6, 2, 0, 0)
  expect(_internal.nextBeijingMidnight(at)).toBe(Date.UTC(2026, 10, 6, 16, 0, 0))
  // the last second of a Beijing day still points at the next one
  const late = Date.UTC(2026, 10, 6, 15, 59, 59)
  expect(_internal.nextBeijingMidnight(late)).toBe(Date.UTC(2026, 10, 6, 16, 0, 0))
  // and the first second after it points a day further
  const early = Date.UTC(2026, 10, 6, 16, 0, 0)
  expect(_internal.nextBeijingMidnight(early)).toBe(Date.UTC(2026, 10, 7, 16, 0, 0))
})
