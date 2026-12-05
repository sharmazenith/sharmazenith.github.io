// Cloudflare Worker: "watched" and "loved" for the movies. It is public, so it is kept apart from the publishing Worker and holds no GitHub or TMDB keys.
// Nothing about a visitor is kept except a random number their browser made up and a keyed fingerprint of their network (never the address itself).
//   GET  /reactions?visitor=ID                            { counts: { "<tmdb>": [watched, loved] }, mine: { "<tmdb>": [0|1, 0|1] } }
//   POST /reactions  { movie, visitor, watched, loved }   sets this visitor's answer, so pressing twice never counts twice -> { counts, mine }
// Needs: a D1 database bound as DB (reactions.sql), the secret REACT_SALT, and the variable SITE_ORIGIN. See REACTIONS.md.

const PER_NETWORK = 3 // browsers on one network that may each count once per movie: a household, not one person clearing their browser again and again
const WRITES_PER_HOUR = 120 // per network
const VISITOR = /^[a-f0-9-]{36}$/

const allowed = (env) => [env.SITE_ORIGIN, "http://localhost:3000", "http://localhost:4321"].filter(Boolean)
function cors(request, env) {
  const origin = request.headers.get("Origin")
  const h = { vary: "Origin", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "content-type", "access-control-max-age": "600", "cache-control": "no-store" }
  if (origin && allowed(env).includes(origin)) h["access-control-allow-origin"] = origin
  return h
}
const json = (body, status, h) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...h } })

/* one home connection changes the second half of an IPv6 address all the time, so only the first half names the network */
export function networkOf(ip) {
  if (!ip.includes(":")) return ip
  const [head, tail = ""] = ip.split("::")
  const a = head ? head.split(":") : [], b = tail ? tail.split(":") : []
  const all = ip.includes("::") ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b] : a
  return all.slice(0, 4).map((x) => x.toLowerCase().replace(/^0+(?=.)/, "")).join(":")
}
async function fingerprint(request, env) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.REACT_SALT), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(networkOf(request.headers.get("CF-Connecting-IP") || "local")))
  return [...new Uint8Array(sig)].slice(0, 16).map((x) => x.toString(16).padStart(2, "0")).join("")
}
async function countsFor(env, movie) {
  const r = await env.DB.prepare("SELECT COALESCE(SUM(watched), 0) AS w, COALESCE(SUM(loved), 0) AS l FROM reactions WHERE movie = ?").bind(movie).first()
  return [r.w, r.l]
}

async function read(url, env, h) {
  const visitor = url.searchParams.get("visitor") || ""
  const counts = {}, mine = {}
  for (const r of (await env.DB.prepare("SELECT movie, SUM(watched) AS w, SUM(loved) AS l FROM reactions GROUP BY movie").all()).results) counts[r.movie] = [r.w, r.l]
  if (VISITOR.test(visitor)) for (const r of (await env.DB.prepare("SELECT movie, watched, loved FROM reactions WHERE visitor = ?").bind(visitor).all()).results) mine[r.movie] = [r.watched, r.loved]
  return json({ counts, mine }, 200, h)
}

async function save(request, env, h) {
  if (!allowed(env).includes(request.headers.get("Origin"))) return json({ error: "forbidden" }, 403, h)
  const input = await request.json().catch(() => null)
  const movie = input?.movie, visitor = input?.visitor
  if (!Number.isInteger(movie) || movie < 1 || movie > 1e9 || typeof visitor !== "string" || !VISITOR.test(visitor) || typeof input.watched !== "boolean" || typeof input.loved !== "boolean") return json({ error: "bad request" }, 400, h)
  const loved = input.loved ? 1 : 0
  const watched = input.watched || loved ? 1 : 0 // loving it means having watched it
  const net = await fingerprint(request, env)
  const hour = Math.floor(Date.now() / 3_600_000)
  const hit = await env.DB.prepare("INSERT INTO hits (net, hour, n) VALUES (?, ?, 1) ON CONFLICT (net, hour) DO UPDATE SET n = n + 1 RETURNING n").bind(net, hour).first()
  if (hit.n > WRITES_PER_HOUR) return json({ error: "Too many taps for now. Try again later." }, 429, h)
  if (hit.n === 1) await env.DB.prepare("DELETE FROM hits WHERE hour < ?").bind(hour - 1).run()
  if (!watched) await env.DB.prepare("DELETE FROM reactions WHERE movie = ? AND visitor = ?").bind(movie, visitor).run()
  else {
    // one statement, so two quick requests cannot both slip past the limit: a known browser may change its answer, a new one needs room on its network
    const r = await env.DB.prepare(
      `INSERT INTO reactions (movie, visitor, net, watched, loved)
       SELECT ?1, ?2, ?3, ?4, ?5 WHERE EXISTS (SELECT 1 FROM reactions WHERE movie = ?1 AND visitor = ?2) OR (SELECT COUNT(*) FROM reactions WHERE movie = ?1 AND net = ?3) < ?6
       ON CONFLICT (movie, visitor) DO UPDATE SET watched = excluded.watched, loved = excluded.loved`,
    ).bind(movie, visitor, net, watched, loved, PER_NETWORK).run()
    if (!r.meta.changes) return json({ error: "This one is already counted from your network." }, 429, h)
  }
  return json({ counts: await countsFor(env, movie), mine: [watched, loved] }, 200, h)
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const h = cors(request, env)
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: h })
    if (url.pathname !== "/reactions") return json({ error: "not found" }, 404, h)
    if (!env.DB || !env.REACT_SALT) return json({ error: "not set up" }, 503, h)
    try {
      if (request.method === "GET") return await read(url, env, h)
      if (request.method === "POST") return await save(request, env, h)
      return json({ error: "not found" }, 404, h)
    } catch {
      return json({ error: "Something went wrong. Nothing was counted." }, 500, h)
    }
  },
}
