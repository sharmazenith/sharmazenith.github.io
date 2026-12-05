// Watched and Loved on the movie wall. One answer per browser per movie, kept by the reactions Worker; pressing again takes it back.
// Nothing is written around the posters: the numbers sit under the eye and the heart, for everyone.
// Until the Worker answers, neither button appears.
import { orderMovies } from "./moviesort"

type Pair = [number, number] // watched, loved
interface Tally { counts: Record<string, Pair>; mine: Record<string, Pair> }

const KEY = "visitor-id"
let spare = ""
function visitor(): string {
  try { let v = localStorage.getItem(KEY); if (!v) { v = crypto.randomUUID(); localStorage.setItem(KEY, v) } return v } catch { return (spare ||= crypto.randomUUID()) }
}

let tally: Tally | null = null
const busy = new Set<string>()
const wall = () => document.querySelector<HTMLElement>(".movies[data-reactions]")

function draw() {
  const box = wall()
  if (!box || !tally) return
  box.setAttribute("data-live", "")
  box.querySelectorAll<HTMLElement>("li[data-tmdb]").forEach((li) => {
    const count = tally!.counts[li.dataset.tmdb!] ?? [0, 0], mine = tally!.mine[li.dataset.tmdb!] ?? [0, 0]
    li.dataset.watched = String(count[0]); li.dataset.loved = String(count[1]) // for ordering by them
    li.querySelectorAll<HTMLButtonElement>("[data-react]").forEach((b) => {
      const i = b.dataset.react === "watched" ? 0 : 1
      b.setAttribute("aria-pressed", String(!!mine[i]))
      b.querySelector("b")!.textContent = String(count[i])
    })
  })
}

async function load() {
  const box = wall()
  if (!box) return
  const show = () => { draw(); orderMovies() } // ordered when the numbers arrive, not on each tap, so a poster never jumps from under the finger
  if (tally) show() // what we already know, at once
  try {
    const res = await fetch(`${box.dataset.reactions}/reactions?visitor=${visitor()}`)
    if (!res.ok) return
    tally = (await res.json()) as Tally
    show()
  } catch { /* the counter is not reachable: the wall works without it */ }
}

/* a tap that was not counted: the buttons shake, and the reason is read out to screen readers */
function refuse(id: string, text: string) {
  const box = wall(), li = box?.querySelector<HTMLElement>(`li[data-tmdb="${id}"]`), out = box?.querySelector<HTMLElement>(".rx-say")
  if (out) out.textContent = text
  li?.setAttribute("data-nope", "")
  window.setTimeout(() => li?.removeAttribute("data-nope"), 450)
}

async function press(button: HTMLButtonElement) {
  const box = wall(), id = button.closest<HTMLElement>("li[data-tmdb]")!.dataset.tmdb!
  if (!box || !tally || busy.has(id)) return
  const before = tally.mine[id] ?? [0, 0], count = tally.counts[id] ?? [0, 0]
  let [watched, loved] = before
  if (button.dataset.react === "watched") { watched = watched ? 0 : 1; if (!watched) loved = 0 }
  else { loved = loved ? 0 : 1; if (loved) watched = 1 } // loving it means having watched it
  navigator.vibrate?.(8) // a small tick under the thumb, where the phone allows it (Android; iPhones do not)
  const set = (mine: Pair, counts: Pair) => { tally!.mine[id] = mine; tally!.counts[id] = counts; draw() }
  set([watched, loved], [count[0] + watched - before[0], count[1] + loved - before[1]]) // shown at once, corrected by the answer
  busy.add(id)
  try {
    const res = await fetch(`${box.dataset.reactions}/reactions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ movie: Number(id), visitor: visitor(), watched: !!watched, loved: !!loved }) })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error)
    set(data.mine, data.counts)
  } catch (e) {
    set(before, count)
    refuse(id, e instanceof Error && e.message && e.name === "Error" ? e.message : "Couldn't count that. Try again in a moment.")
  } finally { busy.delete(id) }
}

// Where there is no hover, the first tap on a poster only brings its buttons up, so nothing is counted by accident.
const openPoster = () => document.querySelector<HTMLElement>(".posters li[data-open]")
document.addEventListener("pointerdown", (e) => { const open = openPoster(); if (open && !open.contains(e.target as Node)) open.removeAttribute("data-open") })
document.addEventListener("click", (e) => {
  const li = (e.target as Element).closest<HTMLElement>(".posters li")
  if (!li || li.hasAttribute("data-open") || e.detail === 0 || !matchMedia("(hover: none)").matches) return
  openPoster()?.removeAttribute("data-open")
  li.setAttribute("data-open", "")
  e.stopPropagation()
}, true)
document.addEventListener("click", (e) => { const b = (e.target as Element).closest<HTMLButtonElement>("[data-react]"); if (b) void press(b) })
document.addEventListener("astro:after-swap", () => void load())
void load()
export {}
