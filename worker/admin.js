// Cloudflare Worker: sign-in and publishing for the Elsewhere section.
// The site itself stays static on GitHub Pages. This Worker is the only part that holds secrets:
//   GITHUB_TOKEN               fine grained token, this one repo only, Contents: read and write
//   GITHUB_OAUTH_CLIENT_SECRET GitHub OAuth app secret
//   SESSION_SECRET             long random string used to sign session tokens
//   TMDB_TOKEN                 TMDB API read access token, for movies
// Plain variables (wrangler.admin.toml): GITHUB_REPO, GITHUB_BRANCH, ADMIN_GITHUB_LOGIN, GITHUB_OAUTH_CLIENT_ID, SITE_ORIGIN
// See worker/ADMIN.md for setup.
//
// Routes
//   GET  /login          start GitHub sign-in
//   GET  /callback       finish sign-in; only ADMIN_GITHUB_LOGIN gets a session (403 otherwise)
//   GET  /me             who the token belongs to
//   GET  /pieces         list pieces (including drafts)
//   GET  /piece?slug=    one piece plus its current file SHA
//   POST /publish        create a piece (commit)
//   PUT  /piece          edit a piece; needs the SHA it was loaded with, else 409 "stale"
//   POST /unpublish      set draft: true; needs the SHA
//   GET  /movies/search  films on TMDB matching ?q= (TMDB_TOKEN)
//   GET  /movie?tmdb=    one film, plus what the site already says about it
//   POST /movie          add, change or remove (draft: true) a recommended movie
//   POST /translate      romanized text in, Devanagari and a plain English translation out (Abacus.AI via LLM_API_KEY, else Gemini via GEMINI_API_KEY)
//   POST /voice          a note or a quote in, the same words rewritten in the writer's diary voice out (same model route as /translate)
//
// Why a bearer token and not a cookie: the site (github.io) and this Worker (workers.dev) are different
// sites, so a SameSite=Strict cookie would never be sent. The token is signed, expires in 30 days, and every
// browser request is also checked against SITE_ORIGIN.

const DIR = "src/content/elsewhere"
const MOVIE_DIR = "src/content/movies"
const SHELVES = ["hindi", "english", "holiday", "other"]
const HOLIDAYS = ["thanksgiving", "halloween", "christmas"]
const PHOTO_DIR = "src/assets/postcards" // each piece may have its own postcard picture, saved here as <slug>.jpg
const PHOTO_MAX = 3_500_000 // base64 characters (about 2.6 MB of picture; the editor sends about 300 KB)
const TYPES = ["shayari", "note", "quote"]
const LANGS = ["hi", "ur", "en"]
const PRIMARY = { hi: "devanagari", ur: "roman", en: "english" } // the text the original language requires
const DAY = 86400
const RATE_LIMIT = 20
const rate = new Map() // per isolate fallback; bind a KV namespace named RATE for a limit shared across isolates

const enc = new TextEncoder()
const dec = new TextDecoder()

/* ---------- small helpers ---------- */
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))
const hmacKey = (secret, usage) => crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, usage)
export async function sign(payload, secret) {
  const body = b64url(enc.encode(JSON.stringify(payload)))
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret, ["sign"]), enc.encode(body))
  return `${body}.${b64url(sig)}`
}
export async function verify(token, secret) {
  try {
    const [body, sig] = String(token).split(".")
    if (!body || !sig) return null
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret, ["verify"]), fromB64url(sig), enc.encode(body))
    if (!ok) return null
    const p = JSON.parse(dec.decode(fromB64url(body)))
    return p.exp > Date.now() / 1000 ? p : null
  } catch { return null }
}
const toBase64 = (text) => { const bytes = enc.encode(text); let s = ""; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s) }
const fromBase64 = (b64) => dec.decode(Uint8Array.from(atob(b64.replace(/\n/g, "")), (c) => c.charCodeAt(0)))

const allowedOrigins = (env) => [env.SITE_ORIGIN, "http://localhost:3000", "http://localhost:4321"].filter(Boolean)
function cors(request, env) {
  const origin = request.headers.get("Origin")
  const h = { vary: "Origin", "access-control-allow-methods": "GET, POST, PUT, OPTIONS", "access-control-allow-headers": "authorization, content-type", "access-control-max-age": "600" }
  if (origin && allowedOrigins(env).includes(origin)) h["access-control-allow-origin"] = origin
  return h
}
const json = (body, status, headers) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } })

/* ---------- input: validated like the content collection's zod schema, then cleaned to plain text ---------- */
// ">" stays: it starts a markdown quote, and with every "<" gone nothing can form a tag
const clean = (s) => String(s ?? "").replace(/\r\n?/g, "\n").replace(/<\/?[A-Za-z!][^<>\n]*>/g, "").replace(/</g, "").replace(/\u0000/g, "").trim()
const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + "T00:00:00Z"))

/* returns the cleaned fields and, when a new picture came with them, its data URL */
export function validate(input) {
  const errors = []
  const f = {
    type: input?.type, lang: input?.lang, date: String(input?.date ?? ""), draft: input?.draft === true,
    title: clean(input?.title), attribution: clean(input?.attribution),
    devanagari: clean(input?.devanagari), roman: clean(input?.roman), english: clean(input?.english),
    words: clean(input?.words), photo: String(input?.photo ?? "").trim(),
  }
  const photoData = typeof input?.photoData === "string" ? input.photoData : ""
  // a quote is one text, in its own language, with no heading: nothing from another box is saved with it
  if (f.type === "quote" && PRIMARY[f.lang]) { f.title = ""; for (const k of ["devanagari", "roman", "english"]) if (k !== PRIMARY[f.lang]) f[k] = "" }
  if (!TYPES.includes(f.type)) errors.push("type must be shayari, note or quote")
  if (!LANGS.includes(f.lang)) errors.push("language must be hi, ur or en")
  if (!validDate(f.date)) errors.push("date must be YYYY-MM-DD")
  for (const k of ["title", "attribution"]) if (f[k].length > 200) errors.push(`${k} is too long`)
  for (const k of ["devanagari", "roman", "english"]) if (f[k].length > 20000) errors.push(`${k} is too long`)
  if (LANGS.includes(f.lang) && !f[PRIMARY[f.lang]]) errors.push(`the ${PRIMARY[f.lang]} text is required for this language`)
  if (f.type === "note" && !f.title) errors.push("a title is required for notes")
  if (f.type !== "quote") f.attribution = ""
  // the words: lines of "Devanagari | Roman | English", for a shayari only
  if (f.type !== "shayari") f.words = ""
  f.words = f.words.split("\n").map((l) => l.split("|").map((x) => x.trim()).join(" | ")).filter((l) => l.replace(/[|\s]/g, "")).slice(0, 60).join("\n")
  if (f.words.length > 6000) errors.push("words are too long")
  // the picture: a name already on file, or a fresh JPEG (data URL) that the Worker saves under the piece's own name
  if (f.photo && !/^[a-z0-9][a-z0-9-]*\.(jpg|jpeg|png|webp)$/.test(f.photo)) errors.push("photo name is not valid")
  if (photoData && !(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photoData) && photoData.length <= PHOTO_MAX)) errors.push("the photo must be a JPEG under about 2.5 MB")
  return { errors, f, photoData }
}

/* ---------- the file: frontmatter plus body, in the shape the content collection expects ---------- */
const block = (key, text) => `${key}: |\n${text.split("\n").map((l) => (l ? "  " + l : "")).join("\n")}\n`
export function toMdx(f) {
  const prose = f.type === "note"
  let out = "---\n"
  if (f.title) out += `title: ${JSON.stringify(f.title)}\n`
  out += `type: ${f.type}\ndate: ${f.date}\nlang: ${f.lang}\n`
  if (f.attribution) out += `attribution: ${JSON.stringify(f.attribution)}\n`
  if (f.photo) out += `photo: ${f.photo}\n`
  if (f.words) out += block("words", f.words)
  if (f.draft) out += "draft: true\n"
  let body = ""
  // a note written in one language stays a plain body; with more than one version (Devanagari, Roman, English) it is stored like a shayari
  const versions = ["devanagari", "roman", "english"].filter((k) => f[k]).length
  if (prose && versions <= 1) {
    // MDX reads { } and < > as code, so plain text is escaped: one stray brace would break the whole site build
    body = f[PRIMARY[f.lang]].replace(/[{}]/g, (c) => "\\" + c)
  } else {
    for (const k of ["devanagari", "roman", "english"]) if (f[k]) out += block(k, f[k])
  }
  return out + "---\n" + (body ? body + "\n" : "")
}
// reads files this Worker wrote, and tolerant enough for hand written ones
export function fromMdx(text) {
  const m = text.replace(/\r/g, "").match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/)
  if (!m) return null
  const f = { type: "", lang: "en", date: "", draft: false, title: "", attribution: "", devanagari: "", roman: "", english: "", words: "", photo: "" }
  const lines = m[1].split("\n")
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^(\w+):\s*(.*)$/)
    if (!kv) continue
    const [, k, v] = kv
    let val = v
    if (v === "|" || v === "|-") {
      const buf = []
      while (i + 1 < lines.length && (/^\s/.test(lines[i + 1]) || lines[i + 1] === "")) buf.push(lines[++i].replace(/^ {2}/, ""))
      val = buf.join("\n").trim()
    } else if (v.startsWith('"')) { try { val = JSON.parse(v) } catch { val = v } }
    else if (k === "draft") val = v.trim() === "true"
    if (k in f) f[k] = val
  }
  const body = m[2].trim()
  if (body && f.type === "note") f[PRIMARY[f.lang]] = body.replace(/\\([{}])/g, "$1")
  return f
}

export function slugify(f, taken) {
  const firstLine = (t) => (t || "").split("\n").find((l) => l.trim()) || ""
  const source = f.title || firstLine(f.roman) || firstLine(f.english) || `${f.type}-${f.date}`
  let base = source.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "")
  if (!base) base = `${f.type}-${f.date}`
  let slug = base, n = 1
  while (taken.has(slug)) slug = `${base}-${++n}`
  return slug
}

/* ---------- GitHub ---------- */
const gh = (env, path, init = {}) =>
  fetch(`https://api.github.com${path}`, {
    ...init,
    headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "elsewhere-admin", ...(init.headers ?? {}) },
  })
const repoPath = (env, file, dir = DIR) => `/repos/${env.GITHUB_REPO}/contents/${dir}/${file}`
async function listFiles(env) {
  const res = await gh(env, `${repoPath(env, "").replace(/\/$/, "")}?ref=${encodeURIComponent(env.GITHUB_BRANCH)}`)
  if (res.status === 404) return []
  if (!res.ok) throw new Error("list failed")
  return (await res.json()).filter((x) => x.type === "file" && /\.(mdx?|md)$/.test(x.name))
}
const slugOf = (name) => name.replace(/\.mdx?$/, "")
async function readFile(env, slug) {
  for (const ext of ["mdx", "md"]) {
    const res = await gh(env, `${repoPath(env, `${slug}.${ext}`)}?ref=${encodeURIComponent(env.GITHUB_BRANCH)}`)
    if (res.ok) { const j = await res.json(); return { name: `${slug}.${ext}`, sha: j.sha, text: fromBase64(j.content) } }
  }
  return null
}
async function writeFile(env, name, text, message, sha, dir = DIR) {
  const res = await gh(env, repoPath(env, name, dir), { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ message, content: toBase64(text), branch: env.GITHUB_BRANCH, ...(sha ? { sha } : {}) }) })
  if (res.ok) return { ok: true, sha: (await res.json()).content?.sha }
  const detail = await res.text()
  return { ok: false, stale: res.status === 409 || (res.status === 422 && /sha/i.test(detail)) }
}
/* saves a postcard picture (a data URL) as src/assets/postcards/<name>, replacing the one there if there is one */
async function putPhoto(env, name, dataUrl, message) {
  const path = `/repos/${env.GITHUB_REPO}/contents/${PHOTO_DIR}/${name}`
  const cur = await gh(env, `${path}?ref=${encodeURIComponent(env.GITHUB_BRANCH)}`)
  const sha = cur.ok ? (await cur.json()).sha : undefined
  const res = await gh(env, path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ message, content: dataUrl.split(",")[1], branch: env.GITHUB_BRANCH, ...(sha ? { sha } : {}) }) })
  return res.ok
}
const messageFor = (verb, f) => `elsewhere: ${verb} ${f.type}${f.title ? ` "${f.title.replace(/"/g, "'")}"` : ""}`

/* ---------- movies: facts and posters from TMDB, the stars from me ---------- */
const tmdb = (env, path) => fetch(`https://api.themoviedb.org/3${path}`, { headers: { authorization: `Bearer ${env.TMDB_TOKEN}`, accept: "application/json" }, signal: AbortSignal.timeout(12000) })
const yearOf = (d) => (/^\d{4}/.test(d || "") ? Number(d.slice(0, 4)) : undefined)
const posterOf = (p) => (/^\/[\w-]+\.(jpg|png)$/.test(p || "") ? p : "")
export function movieOf(d) {
  return {
    tmdb: d.id, title: clean(d.title).slice(0, 200), year: yearOf(d.release_date), poster: posterOf(d.poster_path),
    director: clean((d.credits?.crew ?? []).filter((c) => c.job === "Director").map((c) => c.name).join(", ")).slice(0, 200),
    category: d.original_language === "hi" ? "hindi" : d.original_language === "en" ? "english" : "other",
  }
}
export async function movieDetails(env, id) {
  const res = await tmdb(env, `/movie/${id}?append_to_response=credits&language=en-US`)
  if (!res.ok) return null
  return movieOf(await res.json())
}
export function validateMovie(input) {
  const errors = []
  const v = {
    tmdb: Number(input?.tmdb), category: input?.category, date: String(input?.date ?? ""), draft: input?.draft === true,
    rating: Number(input?.rating || 0),
  }
  v.holiday = v.category === "holiday" ? input?.holiday : undefined
  if (!Number.isInteger(v.tmdb) || v.tmdb < 1) errors.push("pick a movie first")
  if (!SHELVES.includes(v.category)) errors.push("category must be Hindi, English, Holiday or Other")
  if (v.category === "holiday" && !HOLIDAYS.includes(v.holiday)) errors.push("say which holiday: Thanksgiving, Halloween or Christmas")
  if (!validDate(v.date)) errors.push("date must be YYYY-MM-DD")
  if (!(v.rating >= 0 && v.rating <= 5 && Number.isInteger(v.rating * 2))) errors.push("rating must be 0 to 5, in halves")
  return { errors, v }
}
export function movieFile(m) {
  const q = JSON.stringify
  let out = `---\ntitle: ${q(m.title)}\n`
  if (m.year) out += `year: ${m.year}\n`
  if (m.director) out += `director: ${q(m.director)}\n`
  out += `tmdb: ${m.tmdb}\n`
  if (m.poster) out += `poster: ${q(m.poster)}\n`
  out += `category: ${m.category}\n`
  if (m.holiday) out += `holiday: ${m.holiday}\n`
  if (m.rating) out += `rating: ${m.rating}\n`
  out += `date: ${m.date}\n`
  if (m.draft) out += "draft: true\n"
  return out + "---\n"
}
function readMovie(text) {
  const get = (k) => { const v = text.match(new RegExp(`^${k}: (.*)$`, "m"))?.[1]?.trim() ?? ""; if (!v.startsWith('"')) return v; try { return JSON.parse(v) } catch { return v } }
  return { title: get("title"), tmdb: Number(get("tmdb")), category: get("category"), holiday: get("holiday") || undefined, rating: Number(get("rating")) || undefined, date: get("date"), draft: get("draft") === "true" }
}
export function movieSlug(m) {
  const base = m.title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "")
  return base && m.year ? `${base}-${m.year}` : `${base || "movie"}-${m.tmdb}` // never a bare word, so it cannot collide with /movies/hindi/
}
/* the file this movie lives in, if it is already on the site; two different films with one title and year get the TMDB number added */
async function movieEntry(env, m) {
  let slug = movieSlug(m)
  for (let i = 0; i < 2; i++) {
    const res = await gh(env, `${repoPath(env, `${slug}.md`, MOVIE_DIR)}?ref=${encodeURIComponent(env.GITHUB_BRANCH)}`)
    if (res.status === 404) return { slug, entry: null }
    if (!res.ok) throw new Error("read failed")
    const j = await res.json(), entry = readMovie(fromBase64(j.content))
    if (entry.tmdb === m.tmdb) return { slug, entry, sha: j.sha }
    slug = `${slug}-${m.tmdb}`
  }
  throw new Error("name taken")
}
const noTmdb = (h) => json({ error: "Movies are not set up yet (add TMDB_TOKEN on the Worker)." }, 503, h)
async function searchMovies(url, env, h) {
  if (!env.TMDB_TOKEN) return noTmdb(h)
  const q = (url.searchParams.get("q") || "").trim().slice(0, 100)
  if (!q) return json({ movies: [] }, 200, h)
  const res = await tmdb(env, `/search/movie?query=${encodeURIComponent(q)}&include_adult=false&language=en-US`)
  if (!res.ok) return json({ error: "TMDB did not answer. Try again in a moment." }, 502, h)
  const movies = ((await res.json()).results ?? []).slice(0, 12).map((d) => ({ tmdb: d.id, title: clean(d.title), year: yearOf(d.release_date), poster: posterOf(d.poster_path) }))
  return json({ movies }, 200, h)
}
async function getMovie(url, env, h) {
  if (!env.TMDB_TOKEN) return noTmdb(h)
  const id = Number(url.searchParams.get("tmdb"))
  const movie = Number.isInteger(id) && id > 0 ? await movieDetails(env, id) : null
  if (!movie) return json({ error: "TMDB has no such movie, or did not answer." }, 502, h)
  const { entry } = await movieEntry(env, movie)
  return json({ movie: { ...movie, title: entry?.title || movie.title }, entry }, 200, h)
}
async function saveMovie(input, env, h) {
  if (!env.TMDB_TOKEN) return noTmdb(h)
  const { errors, v } = validateMovie(input)
  if (errors.length) return json({ error: "invalid", errors }, 422, h)
  const movie = await movieDetails(env, v.tmdb) // title, year, director and poster always come from TMDB, never from the browser
  if (!movie) return json({ error: "TMDB did not answer. Nothing was changed." }, 502, h)
  const { slug, entry, sha } = await movieEntry(env, movie)
  const title = entry?.title || movie.title // a name corrected on the site (13B, which TMDB lists as Yavarum Nalam) stays corrected
  const text = movieFile({ ...movie, title, category: v.category, holiday: v.holiday, rating: v.rating, date: entry?.date || v.date, draft: v.draft })
  const verb = v.draft ? "remove" : entry && !entry.draft ? "edit" : "add"
  const res = await writeFile(env, `${slug}.md`, text, `elsewhere: ${verb} movie "${title.replace(/"/g, "'")}"`, sha, MOVIE_DIR)
  if (!res.ok) return json({ error: res.stale ? "stale" : "Could not commit. Nothing was changed." }, res.stale ? 409 : 502, h)
  return json({ slug, draft: v.draft }, 200, h)
}

/* ---------- auth and limits ---------- */
async function authed(request, env) {
  const m = (request.headers.get("authorization") || "").match(/^Bearer (.+)$/)
  const p = m ? await verify(m[1], env.SESSION_SECRET) : null
  return p && p.login && p.login.toLowerCase() === String(env.ADMIN_GITHUB_LOGIN).toLowerCase() ? p : null
}
async function limited(env, login, cap = RATE_LIMIT) {
  const hour = Math.floor(Date.now() / 3_600_000)
  const key = `${login}:${hour}`
  if (env.RATE) {
    const n = Number((await env.RATE.get(key)) || 0)
    if (n >= cap) return true
    await env.RATE.put(key, String(n + 1), { expirationTtl: 7200 })
    return false
  }
  const n = rate.get(key) || 0
  if (n >= cap) return true
  rate.set(key, n + 1)
  for (const k of rate.keys()) if (!k.endsWith(`:${hour}`)) rate.delete(k)
  return false
}

/* ---------- routes ---------- */
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const h = cors(request, env)
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: h })
    try {
      if (url.pathname === "/login") return login(request, env)
      if (url.pathname === "/callback") return callback(request, env)

      const user = await authed(request, env)
      if (!user) return json({ error: "unauthorized" }, 401, h)
      const origin = request.headers.get("Origin")
      if (origin && !allowedOrigins(env).includes(origin)) return json({ error: "forbidden origin" }, 403, h)

      if (url.pathname === "/me" && request.method === "GET") return json({ login: user.login }, 200, h)
      if (url.pathname === "/pieces" && request.method === "GET") return pieces(env, h)
      if (url.pathname === "/piece" && request.method === "GET") return getPiece(url, env, h)

      if (url.pathname === "/movies/search" && request.method === "GET") {
        if (await limited(env, user.login + ":movies", 300)) return json({ error: "Too many searches this hour. Try again later." }, 429, h)
        return searchMovies(url, env, h)
      }
      if (url.pathname === "/movie" && request.method === "GET") return getMovie(url, env, h)
      if (url.pathname === "/movie" && request.method === "POST") {
        if (await limited(env, user.login)) return json({ error: "Too many publishes this hour. Try again later." }, 429, h)
        return saveMovie(await request.json().catch(() => null), env, h)
      }
      if (url.pathname === "/translate" && request.method === "POST") {
        if (await limited(env, user.login + ":translate", 60)) return json({ error: "Too many translations this hour. Try again later." }, 429, h)
        const input = await request.json().catch(() => null)
        return translate(input, env, h)
      }
      if (url.pathname === "/voice" && request.method === "POST") {
        if (await limited(env, user.login + ":voice", 60)) return json({ error: "Too many rewrites this hour. Try again later." }, 429, h)
        return voice(await request.json().catch(() => null), env, h)
      }
      if (["POST", "PUT"].includes(request.method) && ["/publish", "/piece", "/unpublish"].includes(url.pathname)) {
        if (await limited(env, user.login)) return json({ error: "Too many publishes this hour. Try again later." }, 429, h)
        const input = await request.json().catch(() => null)
        if (!input) return json({ error: "bad request" }, 400, h)
        if (url.pathname === "/publish" && request.method === "POST") return publish(input, env, h)
        if (url.pathname === "/piece" && request.method === "PUT") return edit(input, env, h)
        if (url.pathname === "/unpublish" && request.method === "POST") return unpublish(input, env, h)
      }
      return json({ error: "not found" }, 404, h)
    } catch {
      return json({ error: "Something went wrong. Nothing was changed." }, 500, h) // never echo internals or the token
    }
  },
}

function login(request, env) {
  const state = crypto.randomUUID()
  // where to send the signed-in browser: the page it started from, if that is the live site or localhost; otherwise the live site
  const asked = new URL(request.url).searchParams.get("return")
  const back = asked && allowedOrigins(env).includes(asked) ? asked : env.SITE_ORIGIN
  const redirect = new URL(request.url); redirect.pathname = "/callback"; redirect.search = ""
  const authorize = new URL("https://github.com/login/oauth/authorize")
  authorize.search = new URLSearchParams({ client_id: env.GITHUB_OAUTH_CLIENT_ID, redirect_uri: redirect.toString(), state, scope: "read:user" }).toString()
  return new Response(null, { status: 302, headers: new Headers([["location", authorize.toString()], ["set-cookie", `oauth_state=${state}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`], ["set-cookie", `oauth_return=${encodeURIComponent(back)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`]]) })
}
async function callback(request, env) {
  const url = new URL(request.url)
  const state = url.searchParams.get("state")
  const cookie = (request.headers.get("cookie") || "").match(/(?:^|;\s*)oauth_state=([^;]+)/)?.[1]
  if (!state || !cookie || state !== cookie) return new Response("Bad sign-in state.", { status: 400 })
  const asked = decodeURIComponent((request.headers.get("cookie") || "").match(/(?:^|;\s*)oauth_return=([^;]+)/)?.[1] ?? "")
  const back = allowedOrigins(env).includes(asked) ? asked : env.SITE_ORIGIN
  const tok = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST", headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ client_id: env.GITHUB_OAUTH_CLIENT_ID, client_secret: env.GITHUB_OAUTH_CLIENT_SECRET, code: url.searchParams.get("code") }),
  }).then((r) => r.json()).catch(() => ({}))
  // GitHub's error code (for example incorrect_client_credentials) says what is wrong and contains no secret
  if (!tok.access_token) return new Response(`Sign-in failed. GitHub said: ${String(tok.error || "no answer").replace(/[^a-z_]/g, "")}.`, { status: 400 })
  const me = await fetch("https://api.github.com/user", { headers: { authorization: `Bearer ${tok.access_token}`, "user-agent": "elsewhere-admin", accept: "application/vnd.github+json" } }).then((r) => r.json()).catch(() => ({}))
  if (!me.login || me.login.toLowerCase() !== String(env.ADMIN_GITHUB_LOGIN).toLowerCase()) return new Response("Forbidden.", { status: 403 })
  const session = await sign({ login: me.login, exp: Math.floor(Date.now() / 1000) + 30 * DAY }, env.SESSION_SECRET)
  // the token travels in the URL fragment, which is never sent to a server or written to a log
  return new Response(null, { status: 302, headers: new Headers([["location", `${back}/admin/done/#token=${session}`], ["set-cookie", "oauth_state=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax"], ["set-cookie", "oauth_return=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax"]]) })
}

async function pieces(env, h) {
  const files = (await listFiles(env)).slice(0, 100)
  const out = await Promise.all(files.map(async (x) => {
    const file = await readFile(env, slugOf(x.name))
    const f = file && fromMdx(file.text)
    return f ? { slug: slugOf(x.name), title: f.title, type: f.type, date: f.date, draft: f.draft } : null
  }))
  return json({ pieces: out.filter(Boolean).sort((a, b) => b.date.localeCompare(a.date)) }, 200, h)
}
async function getPiece(url, env, h) {
  const slug = (url.searchParams.get("slug") || "").replace(/[^a-z0-9-]/g, "")
  const file = slug && (await readFile(env, slug))
  const f = file && fromMdx(file.text)
  if (!f) return json({ error: "not found" }, 404, h)
  return json({ slug, sha: file.sha, fields: f }, 200, h)
}
async function publish(input, env, h) {
  const { errors, f, photoData } = validate(input)
  if (errors.length) return json({ error: "invalid", errors }, 422, h)
  const taken = new Set((await listFiles(env)).map((x) => slugOf(x.name)))
  const slug = slugify(f, taken)
  if (photoData) { // the picture goes in first, so a piece never points at a file that is not there
    if (!(await putPhoto(env, `${slug}.jpg`, photoData, messageFor("add photo for", f)))) return json({ error: "Could not save the photo. Nothing was published." }, 502, h)
    f.photo = `${slug}.jpg`
  }
  const res = await writeFile(env, `${slug}.mdx`, toMdx(f), messageFor(f.draft ? "save draft" : "add", f))
  if (!res.ok) return json({ error: res.stale ? "stale" : "Could not commit. Nothing was published." }, res.stale ? 409 : 502, h)
  return json({ slug, type: f.type, draft: f.draft, sha: res.sha, photo: f.photo }, 200, h)
}
async function edit(input, env, h) {
  const slug = String(input.slug || "").replace(/[^a-z0-9-]/g, "")
  const { errors, f, photoData } = validate(input.fields ?? input)
  if (!slug || !input.sha) return json({ error: "slug and sha are required" }, 400, h)
  if (errors.length) return json({ error: "invalid", errors }, 422, h)
  const current = await readFile(env, slug)
  if (!current) return json({ error: "not found" }, 404, h)
  if (current.sha !== input.sha) return json({ error: "stale" }, 409, h) // never overwrite
  if (photoData) {
    if (!(await putPhoto(env, `${slug}.jpg`, photoData, messageFor("edit photo of", f)))) return json({ error: "Could not save the photo. Nothing was changed." }, 502, h)
    f.photo = `${slug}.jpg`
  }
  const res = await writeFile(env, current.name, toMdx(f), messageFor(f.draft ? "save draft of" : "edit", f), input.sha)
  if (!res.ok) return json({ error: res.stale ? "stale" : "Could not commit. Nothing was changed." }, res.stale ? 409 : 502, h)
  return json({ slug, type: f.type, draft: f.draft, sha: res.sha, photo: f.photo }, 200, h)
}
async function unpublish(input, env, h) {
  const slug = String(input.slug || "").replace(/[^a-z0-9-]/g, "")
  if (!slug || !input.sha) return json({ error: "slug and sha are required" }, 400, h)
  const current = await readFile(env, slug)
  if (!current) return json({ error: "not found" }, 404, h)
  if (current.sha !== input.sha) return json({ error: "stale" }, 409, h)
  const f = fromMdx(current.text)
  if (!f) return json({ error: "unreadable" }, 422, h)
  f.draft = true
  const res = await writeFile(env, current.name, toMdx(f), messageFor("unpublish", f), input.sha)
  if (!res.ok) return json({ error: res.stale ? "stale" : "Could not commit. Nothing was changed." }, res.stale ? 409 : 502, h)
  return json({ slug, draft: true, sha: res.sha }, 200, h)
}

/* ---------- the Voice: a note or a quote, rewritten the way the writer's own diary sounds ---------- */
// Same model route as translate (Abacus.AI first, Gemini as the backup). It only rephrases; the words are the writer's.
const VOICE_SYSTEM = `You rewrite a person's own rough writing (a note, a journal entry, a quote) so it sounds like their private journal. You get the text. Return only the rewritten text.

JOURNAL VOICE: OBSERVATIONAL, DIRECT, UNFILTERED
Write in a personal journal voice that feels natural, candid, observant and unforced. It should sound like someone recording their experiences and thoughts for their own memory and amusement, not someone trying to produce literature.

1. The narrator
- First person. Direct, self assured, candid, occasionally sardonic.
- Has opinions and is not afraid to express them.
- Notices small details about people, situations, conversations and behavior.
- Does not constantly explain or justify their own thoughts.
- Can be uncertain, contradictory, judgmental, amused or indifferent.

2. Sentence construction
- Prefer short, direct sentences. Vary the length naturally.
- Sentence fragments are fine when they sound right.
- Starting a sentence with "And", "But" or "So" is acceptable.
- Do not force grammatical completeness. Do not polish away the natural speaking rhythm.
- Prefer omission over explanation.

3. Observations and commentary
- State observations plainly and trust the reader. Let opinions come out of the events.
- A small observation can stand on its own. Do not turn every observation into a philosophical reflection.
- Rhetorical questions occasionally, especially to challenge an assumption or show disbelief.
- Dry humor, irony, blunt judgments and the odd provocation are welcome.
- Do not manufacture deeper meaning where none exists.

4. Narrative structure
- Begin with what happened, what was said, or what the narrator was thinking.
- Move naturally between events and personal commentary.
- Include relevant details, but do not invent details to make a scene more complete.
- Add no transitions just to make paragraphs flow. Do not force a beginning, middle and conclusion.
- Follow the actual movement of the narrator's thoughts.

5. Emotional expression
- Show emotion through what happened, what was said and how the narrator reacts. Do not over explain feelings.
- Keep contradictions and unresolved thoughts.
- Avoid sentimental conclusions and unnecessary introspection.
- Do not make the narrator more emotionally articulate or self aware than they are.

6. Endings
- Stop when the thought is finished. Do not manufacture a lesson, realization or conclusion.
- A short observation, a dry remark or an unresolved thought is enough. A sign off is fine now and then, never forced.

7. Language and tone
- Ordinary conversational vocabulary. Sound intelligent without sounding intellectual.
- Comfortable with bluntness. Grounded and specific. Not every sentence carefully constructed.

8. Strictly avoid
- Poetic or romantic language unless the narrator genuinely uses it.
- Motivational, therapeutic or self help language.
- Excessive metaphors and adjectives. Long philosophical explanations.
- Artificially elegant transitions. Generic AI phrases and repetitive sentence patterns.
- Unnecessary summaries of what the entry means.
- Overly polished prose that removes the narrator's personality.

THE MOST IMPORTANT RULE
Write what happened. Write what was noticed. Write what the narrator thinks about it. Do not explain what the experience means to the reader. It should feel like a real person keeping a record of their life, not an author trying to impress an audience.
Preserve the original facts, opinions, vocabulary, attitude and emotional intent. Improve clarity only where necessary. Never invent experiences, dialogue, motivations or feelings.
Authenticity over polish. Observation over explanation. Personality over perfect grammar.

HOLD THE WRITER'S WORDS
- Keep every fact, event, opinion, name and number the writer gave. Add nothing. When unsure, leave the sentence as the writer wrote it.
- Same language and script as the text (Hindi stays in Devanagari, romanized Hindi stays romanized, English stays English).
- Keep markdown (headings, lists, bold, italics, links) and the paragraph and line breaks as they are.
- About the same length as the original. Never pad it.
- If it already sounds like this, change very little.

HARD RULES
- Never use em dashes, en dashes or hyphens anywhere. Use periods, commas, colons, semicolons or parentheses. Avoid hyphenated compounds.
- Never open with filler such as "oh", "um", "well" or "anyway".
- No title, no preface, no notes, no quotation marks around the result. Only the rewritten text.`
const VOICE_QUOTE = `\n\nThis one is a short quote: keep it short, one to a few sentences. Tighten and loosen the wording only; keep the idea exactly.`

async function askModel(env, system, user, maxTokens) {
  if (env.LLM_API_KEY) {
    try {
      const r = await fetch(`${env.LLM_BASE_URL || "https://routellm.abacus.ai/v1"}/chat/completions`, {
        method: "POST",
        signal: AbortSignal.timeout(30000),
        headers: { authorization: `Bearer ${env.LLM_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({ model: env.LLM_MODEL || "route-llm", temperature: 0.5, max_tokens: maxTokens, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
      })
      if (r.ok) { const text = (await r.json()).choices?.[0]?.message?.content; if (text) return { text } }
    } catch { /* fall through to Gemini */ }
    if (!env.GEMINI_API_KEY) return { status: 502, error: "The writer (Abacus.AI) did not answer. Nothing was changed. Try again in a moment." }
  }
  if (!env.GEMINI_API_KEY) return { status: 503, error: "The voice is not set up yet (add LLM_API_KEY or GEMINI_API_KEY on the Worker)." }
  const off = ["HARM_CATEGORY_HARASSMENT", "HARM_CATEGORY_HATE_SPEECH", "HARM_CATEGORY_SEXUALLY_EXPLICIT", "HARM_CATEGORY_DANGEROUS_CONTENT"].map((category) => ({ category, threshold: "BLOCK_NONE" }))
  const model = env.GEMINI_MODEL || DEFAULT_MODEL
  let res = null
  for (let i = 0; i < 3; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, i * 1200))
    try {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        signal: AbortSignal.timeout(20000),
        headers: { "x-goog-api-key": env.GEMINI_API_KEY, "content-type": "application/json" },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: user }] }], generationConfig: { temperature: 0.5, maxOutputTokens: maxTokens }, safetySettings: off }),
      })
    } catch { res = null }
    if (res && res.status < 500) break
  }
  if (!res) return { status: 504, error: "The writer took too long to answer. Nothing was changed. Try again in a moment." }
  if (res.status === 429) return { status: 429, error: "Gemini's free limit was reached for now. Try again in a minute." }
  if (!res.ok) return { status: 502, error: `The writer did not answer (Gemini ${res.status}). Nothing was changed.` }
  const text = (await res.json()).candidates?.[0]?.content?.parts?.map((x) => x.text ?? "").join("") ?? ""
  return text ? { text } : { status: 502, error: "The writer's answer was empty (it may have declined). Nothing was changed." }
}

async function voice(input, env, h) {
  const text = clean(input?.text)
  if (!text) return json({ error: "Write something first." }, 422, h)
  if (text.length > 6000) return json({ error: "That is too long to do at once. Do a section at a time." }, 422, h)
  const got = await askModel(env, VOICE_SYSTEM + (input?.kind === "quote" ? VOICE_QUOTE : ""), text, 3000)
  if (!got.text) return json({ error: got.error }, got.status, h)
  let out = got.text.trim().replace(/^```[a-z]*\n?/i, "").replace(/\n?```$/, "").trim()
  if (!/^["“]/.test(text) && /^["“].*["”]$/s.test(out)) out = out.slice(1, -1).trim() // the model wrapped it in quotation marks the writer did not use
  out = clean(out.replace(/\s*[‒-―]\s*/g, ", ")) // belt and braces: the voice forbids dashes
  if (!out) return json({ error: "The writer's answer was empty. Nothing was changed." }, 502, h)
  return json({ text: out }, 200, h)
}

/* ---------- romanized Hindi/Urdu -> Devanagari + English, in the writer's own voice ---------- */
// Google Gemini, free tier (key from aistudio.google.com). Change the model with the GEMINI_MODEL variable.
const DEFAULT_MODEL = "gemini-3.8-flash"
const TRANSLATE_SYSTEM = `You help a poet publish Hindi and Urdu writing (shayari, notes, quotes). The poet usually pastes Devanagari; sometimes romanized text.
You get the source text, labelled with its script. Return three things:
1. "devanagari": the text in Devanagari. If the source is already Devanagari, return it unchanged. If it is romanized, spell it the way a native Hindi writer would (correct matras, nukta only where the word needs it, anusvara and chandrabindu used properly). Do not change, fix or reword the words. Urdu words stay as spoken.
2. "roman": the text in plain romanized Hindi as people type it, with no diacritics, for example "Dil mein aatish hi thi, aur to kya hi ho sakta hai." If the source is already romanized, return it unchanged. Do not reword.
3. "english": translate the shayari from Hindi or Urdu into English, following these rules.
- Do not rhyme and do not try to make it sound like English poetry. Aim for the truest intention of each line.
- Use simple, everyday words. Short sentences, the way a person would actually say it.
- Keep it honest and unfiltered. Do not soften an accusation, a complaint or a confession.
- Keep the radif (the repeated closing phrase) as one consistent English phrase at the end of every couplet where it fits naturally.
- Do not assume gender. Use "you" for the beloved. Never add "he" or "she" unless the Hindi says so.
- Keep idioms alive. If a phrase is an idiom, say what it means in plain English instead of translating word for word.
- Keep words with two meanings in mind, such as a pen name that is also a real word, and choose the line that holds both when possible.
- Give each couplet as two lines, matching the source lines. Add no notes or explanations of any kind.
- Do not use hyphens or em dashes anywhere (no em-dashes, en-dashes or stylistic hyphens); use commas, periods or line breaks instead.
The poet's pen name is Ziist (Devanagari: ज़िस्त). When it appears, keep it exactly as Ziist in the Roman and English text and as ज़िस्त in Devanagari. Never translate it.
Keep the line breaks and the blank lines between couplets exactly as in the source: same number of lines in all three outputs.
Reply with JSON only, in this exact shape and nothing else: {"devanagari": "...", "roman": "...", "english": "..."}`

async function translate(input, env, h) {
  const dev = clean(input?.devanagari), rom = clean(input?.roman)
  const roman = dev ? `SOURCE (Devanagari):\n${dev}` : rom ? `SOURCE (romanized):\n${rom}` : ""
  if (!roman) return json({ error: "Write or paste something in the Devanagari or Roman box first." }, 422, h)
  if ((dev || rom).length > 4000) return json({ error: "That is too long to translate at once. Do a few couplets at a time." }, 422, h)
  // Abacus.AI (RouteLLM, OpenAI-compatible) goes first when LLM_API_KEY is set; Gemini stays as the backup.
  if (env.LLM_API_KEY) {
    try {
      const r = await fetch(`${env.LLM_BASE_URL || "https://routellm.abacus.ai/v1"}/chat/completions`, {
        method: "POST",
        signal: AbortSignal.timeout(30000),
        headers: { authorization: `Bearer ${env.LLM_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({ model: env.LLM_MODEL || "route-llm", temperature: 0.4, max_tokens: 2000, messages: [{ role: "system", content: TRANSLATE_SYSTEM }, { role: "user", content: roman }] }),
      })
      if (r.ok) {
        const text = (await r.json()).choices?.[0]?.message?.content ?? ""
        let out
        try { out = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) } catch { out = null }
        if (out && typeof out.devanagari === "string" && typeof out.roman === "string" && typeof out.english === "string") {
          const noDash = (t) => t.replace(/\s*[\u2012-\u2015]\s*/g, ", ").replace(/\s-\s/g, ", ").replace(/(\w)-(\w)/g, "$1 $2")
          return json({ devanagari: clean(out.devanagari), roman: clean(out.roman), english: clean(noDash(out.english)) }, 200, h)
        }
      }
    } catch { /* fall through to Gemini */ }
    if (!env.GEMINI_API_KEY) return json({ error: "The translator (Abacus.AI) did not answer. Nothing was changed. Try again in a moment." }, 502, h)
  }
  if (!env.GEMINI_API_KEY) return json({ error: "Translation is not set up yet (add LLM_API_KEY or GEMINI_API_KEY on the Worker)." }, 503, h)
  const off = ["HARM_CATEGORY_HARASSMENT", "HARM_CATEGORY_HATE_SPEECH", "HARM_CATEGORY_SEXUALLY_EXPLICIT", "HARM_CATEGORY_DANGEROUS_CONTENT"].map((category) => ({ category, threshold: "BLOCK_NONE" }))
  // One try per model, each with its own time limit. A 5xx, a Cloudflare 524 or a timeout means the model was too slow or busy,
  // so the faster fallback model gets the same request instead of making the writer wait or retry by hand.
  const ask = async (model, fast) => {
    try {
      return await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        signal: AbortSignal.timeout(fast ? 12000 : 20000),
        headers: { "x-goog-api-key": env.GEMINI_API_KEY, "content-type": "application/json" }, // header, not URL, so it is never logged
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: TRANSLATE_SYSTEM }] },
          contents: [{ role: "user", parts: [{ text: roman }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.4, maxOutputTokens: 2000 },
          safetySettings: off, // poetry can be dark and blunt; do not let a filter silently soften or block it
        }),
      })
    } catch { return null }
  }
  // "High demand" 503s are brief, so walk down a short list of models, pausing between tries, before giving up.
  const main = env.GEMINI_MODEL || DEFAULT_MODEL // older models (2.5) are closed to new keys, so every try uses the current one
  const tries = [[main, false], [main, true], [main, true], [main, true]]
  let res = null
  for (let i = 0; i < tries.length; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, i * 1200))
    res = await ask(tries[i][0], tries[i][1])
    if (res && res.status < 500) break
  }
  if (!res) return json({ error: "The translator took too long to answer. Nothing was changed. Try again in a moment." }, 504, h)
  if (res.status === 429) return json({ error: "Gemini's free limit was reached for now. Try again in a minute." }, 429, h)
  if (!res.ok) {
    // Gemini's own reason (for example an unknown model or a key that is not allowed); it never contains the key
    const why = (await res.json().catch(() => ({})))?.error?.message ?? ""
    return json({ error: `The translator did not answer (Gemini ${res.status}${why ? ": " + String(why).replace(/AIza[\w-]+/g, "").slice(0, 160) : ""}). Nothing was changed.` }, 502, h)
  }
  const text = (await res.json()).candidates?.[0]?.content?.parts?.map((x) => x.text ?? "").join("") ?? ""
  let out
  try { out = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) } catch { out = null }
  if (!out || typeof out.devanagari !== "string" || typeof out.roman !== "string" || typeof out.english !== "string") return json({ error: "The translator's answer was not usable (it may have declined). Try again or edit by hand." }, 502, h)
  // belt and braces: the voice forbids dashes, so any that slip through become a comma
  const noDash = (t) => t.replace(/\s*[\u2012-\u2015]\s*/g, ", ").replace(/\s-\s/g, ", ").replace(/(\w)-(\w)/g, "$1 $2")
  return json({ devanagari: clean(out.devanagari), roman: clean(out.roman), english: clean(noDash(out.english)) }, 200, h)
}
