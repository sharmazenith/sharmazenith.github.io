// Admin only: add, change or remove a movie. The search and the commit both happen in the Worker, so the TMDB token never reaches the browser.
import { call, explain, today } from "./admin"

interface Found { tmdb: number; title: string; year?: number; poster: string }
interface Details extends Found { director: string; category: string }
interface Entry { rating?: number; category: string; holiday?: string; draft: boolean }

const POSTER = "https://image.tmdb.org/t/p/"
const tpl = () => document.getElementById("movie-tpl") as HTMLTemplateElement | null
let form: HTMLFormElement | null = null
let picked: { movie: Details; entry: Entry | null } | null = null
let timer = 0
let search: AbortController | undefined
let busy = false

const q = <T extends Element = HTMLElement>(s: string) => form!.querySelector<T>(s)!
const say = (text: string) => { if (form) q(".mf-msg").textContent = text }
const why = (r: { status: number; data: any }) =>
  r.status === 404 ? "Movies aren't set up on the publishing service yet." : r.status === 409 ? "This movie changed elsewhere. Pick it again." : explain(r)

function stars() {
  const v = Number(q<HTMLInputElement>('[name="rating"]').value)
  q(".mf-rated .stars").style.setProperty("--r", String(v))
  q(".mf-rated output").textContent = v ? `${v} of 5` : "No stars"
}
function shelf(key: string) {
  form!.querySelectorAll<HTMLButtonElement>("[data-shelf]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.shelf === key)))
  q(".mf-which").hidden = key !== "holiday" // only a holiday film is asked which holiday
}
function holiday(key: string) { form!.querySelectorAll<HTMLButtonElement>("[data-holiday]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.holiday === key))) }
const chosen = (kind: "shelf" | "holiday") => form!.querySelector<HTMLElement>(`[data-${kind}][aria-pressed="true"]`)?.dataset[kind]

async function find() {
  const text = q<HTMLInputElement>(".mf-q").value.trim()
  const list = q(".mf-results")
  search?.abort()
  if (text.length < 2) { list.replaceChildren(); return }
  search = new AbortController()
  const r = await call("GET", `/movies/search?q=${encodeURIComponent(text)}`, undefined, search.signal)
  if (r.status === -1 || !form) return
  if (r.status !== 200) { list.replaceChildren(); say(why(r)); return }
  const found = r.data.movies as Found[]
  say(found.length ? "" : "No matches. Try the original title.")
  list.replaceChildren(...found.map((m) => {
    const li = document.createElement("li"), b = document.createElement("button")
    b.type = "button"; b.dataset.pick = String(m.tmdb)
    const art = document.createElement("span"); art.className = "poster"
    if (m.poster) { const img = document.createElement("img"); img.src = `${POSTER}w185${m.poster}`; img.alt = ""; img.loading = "lazy"; art.append(img) }
    const name = document.createElement("span"); name.className = "mf-hit"; name.textContent = m.year ? `${m.title} (${m.year})` : m.title
    b.append(art, name); li.append(b); return li
  }))
}

async function pick(id: number) {
  say("Fetching…")
  const r = await call("GET", `/movie?tmdb=${id}`)
  if (!form) return
  if (r.status !== 200) { say(why(r)); return }
  picked = r.data
  const { movie, entry } = picked!
  q(".mf-results").replaceChildren()
  q(".mf-picked").hidden = false
  const img = q<HTMLImageElement>(".mf-poster")
  img.hidden = !movie.poster; if (movie.poster) img.src = `${POSTER}w342${movie.poster}`
  q(".mf-name").textContent = movie.year ? `${movie.title} (${movie.year})` : movie.title
  q(".mf-by").textContent = movie.director ? `Directed by ${movie.director}` : ""
  shelf(entry?.category ?? movie.category)
  holiday(entry?.holiday ?? "") // nothing is chosen for you
  q<HTMLInputElement>('[name="rating"]').value = String(entry?.rating ?? 0); stars()
  const remove = q<HTMLButtonElement>('[data-mf="remove"]'); remove.hidden = !entry || entry.draft; remove.textContent = "Remove from site"; remove.dataset.armed = ""
  q('[type="submit"]').textContent = entry && !entry.draft ? "Save changes" : "Publish"
  say(entry && !entry.draft ? "Already on your site. Saving replaces it." : "")
}

async function save(draft: boolean) {
  if (!picked || busy) return
  // taking a film down keeps it on the shelf it was on, whatever is pressed now
  const category = draft ? picked.entry?.category ?? chosen("shelf") : chosen("shelf")
  const which = category !== "holiday" ? undefined : draft ? picked.entry?.holiday : chosen("holiday")
  if (!draft && category === "holiday" && !which) { say("Which holiday is it for?"); return }
  busy = true
  form!.querySelectorAll<HTMLButtonElement>(".mf-go button").forEach((b) => (b.disabled = true))
  say(draft ? "Removing…" : "Publishing…")
  const r = await call("POST", "/movie", {
    tmdb: picked.movie.tmdb, date: today(), draft,
    category, holiday: which,
    rating: Number(q<HTMLInputElement>('[name="rating"]').value),
  })
  busy = false
  if (!form) return
  form.querySelectorAll<HTMLButtonElement>(".mf-go button").forEach((b) => (b.disabled = false))
  if (r.status !== 200) { say(why(r)); return }
  say(draft ? "Removed. It will leave the site in about a minute." : "Saved. It will appear on the site in about a minute.")
  picked.entry = { category: category!, holiday: which, draft }
  q<HTMLButtonElement>('[data-mf="remove"]').hidden = draft
}

function open(id?: number) {
  const pane = document.getElementById("pane"), t = tpl()
  if (!pane || !t) return
  form = t.content.firstElementChild!.cloneNode(true) as HTMLFormElement
  picked = null; busy = false
  // on the form itself, so it runs before the page router, which would otherwise send the form off as a page visit
  form.addEventListener("submit", (e) => { e.preventDefault(); if (picked) void save(false); else { clearTimeout(timer); void find() } })
  pane.replaceChildren(form)
  const mid = document.getElementById("middle"); if (mid) mid.scrollTop = 0
  if (matchMedia("(max-width: 767px)").matches) form.scrollIntoView({ block: "start" })
  if (id) void pick(id) // from the dots on a poster
  else q<HTMLInputElement>(".mf-q").focus({ preventScroll: true })
}

document.addEventListener("click", (e) => {
  const t = e.target as Element
  if (t.closest("#movie-entry")) { open(); return }
  const dots = t.closest<HTMLButtonElement>("[data-edit-movie]"); if (dots) { open(Number(dots.dataset.editMovie)); return }
  if (!form?.isConnected || !form.contains(t)) return
  const hit = t.closest<HTMLButtonElement>("[data-pick]"); if (hit) { void pick(Number(hit.dataset.pick)); return }
  const s = t.closest<HTMLButtonElement>("[data-shelf]"); if (s) { shelf(s.dataset.shelf!); say(""); return }
  const h = t.closest<HTMLButtonElement>("[data-holiday]"); if (h) { holiday(h.dataset.holiday!); say(""); return }
  const act = t.closest<HTMLButtonElement>("[data-mf]"); if (!act) return
  if (act.dataset.mf === "close") location.reload() // back to the page as visitors see it
  else if (act.dataset.armed !== "1") { act.dataset.armed = "1"; act.textContent = "Confirm remove" }
  else void save(true)
})
document.addEventListener("input", (e) => {
  if (!form?.isConnected) return
  const t = e.target as HTMLInputElement
  if (t.matches(".mf-q")) { clearTimeout(timer); picked = null; q(".mf-picked").hidden = true; say(""); timer = window.setTimeout(() => void find(), 350) }
  else if (t.name === "rating" && form.contains(t)) stars()
})
// Enter in the search box must not publish the movie picked before
document.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.target as Element).matches?.(".mf-q")) { e.preventDefault(); clearTimeout(timer); void find() } })
