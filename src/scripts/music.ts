// Background music. Loaded once by frame.ts, so it keeps playing across client-side navigation.
// Browsers block audio until the visitor interacts, so playback starts on the first click, tap or key.
// Visitors can turn it off (remembered), and pick any track from the footer's Tracks panel.

const KEY = "music"
const NAMES = ["Low Tide Drift", "Fog Horizon", "Glacier Line", "Paper Lanterns", "Slow Orbit", "Rain on Tin", "Last Light Café", "Velvet Hours", "Northern Window"]
const TRACKS = NAMES.map((name, i) => ({ url: `/audio/music/ambient-0${i + 1}.mp3`, name }))
const VOLUME = 0.35
// The files already fade in from near silence, so ours is only a short click guard. A long fade made tracks sound like they started late.
const FADE_MS = 200

function readPref(): boolean {
  try { return localStorage.getItem(KEY) !== "off" } catch { return true }
}
let wanted = readPref()
let started = false
let loop = false
let current = -1
const history: number[] = [] // tracks played before the current one, so Prev goes back to what you heard

// shuffled queue of indexes, reshuffled when exhausted; never repeats the track just played
let queue: number[] = []
function nextIndex(): number {
  if (!queue.length) {
    queue = TRACKS.map((_, i) => i).sort(() => Math.random() - 0.5)
    if (queue[queue.length - 1] === current && queue.length > 1) queue.unshift(queue.pop()!)
  }
  return queue.pop()!
}

const audio = new Audio()
audio.preload = "none"
audio.volume = 0
let fadeTimer = 0

function fadeTo(target: number, ms: number, done?: () => void) {
  clearInterval(fadeTimer)
  const from = audio.volume
  const t0 = performance.now()
  fadeTimer = window.setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / ms)
    audio.volume = from + (target - from) * k
    if (k >= 1) { clearInterval(fadeTimer); done?.() }
  }, 40)
}

const list = document.getElementById("tracks-list")
function paintList() {
  list?.querySelectorAll("button").forEach((b, i) => {
    if (i === current && wanted) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current")
  })
}

function playIndex(i: number, back = false) {
  if (!back && current >= 0 && current !== i) history.push(current)
  current = i
  queue = queue.filter((q) => q !== i)
  audio.src = TRACKS[i].url
  audio.currentTime = 0 // always from the beginning, including when the same track is picked again
  paintList()
  audio.play().then(() => fadeTo(VOLUME, FADE_MS)).catch(() => { /* blocked or offline: the next interaction retries */ started = false })
}
audio.addEventListener("ended", () => { if (!wanted) return; if (loop) { audio.currentTime = 0; void audio.play() } else playIndex(nextIndex()) })
// a broken file must not stall the playlist
audio.addEventListener("error", () => { if (wanted && started) setTimeout(() => playIndex(nextIndex()), 1500) })

function start(e?: Event) {
  // a click on the Tracks button or inside its panel is a track choice, handled there, so don't start a random one first
  if ((e?.target as Element | null)?.closest?.("#tracks-panel, #tracks")) return
  if (started || !wanted) return
  started = true
  playIndex(current >= 0 ? current : nextIndex())
}
for (const ev of ["pointerdown", "keydown", "touchend"]) addEventListener(ev, start, { passive: true })

const btn = document.getElementById("music") as HTMLButtonElement | null
function paint() {
  if (!btn) return
  btn.textContent = wanted ? "Music on" : "Music off"
  btn.setAttribute("aria-pressed", String(wanted))
  paintList()
}
function setWanted(on: boolean) {
  wanted = on
  try { localStorage.setItem(KEY, on ? "on" : "off") } catch { /* private mode: lasts this visit */ }
  paint()
  if (!on) { fadeTo(0, 400, () => audio.pause()); return }
  if (started && audio.src) { void audio.play().then(() => fadeTo(VOLUME, 600)).catch(() => {}) } else { started = false; start() }
}
paint()
btn?.addEventListener("click", () => setWanted(!wanted))

// ---- track picker ----
const panel = document.getElementById("tracks-panel") as HTMLElement | null
const opener = document.getElementById("tracks") as HTMLButtonElement | null
if (list && panel && opener) {
  TRACKS.forEach((t, i) => {
    const li = document.createElement("li")
    const b = document.createElement("button")
    b.type = "button"
    b.innerHTML = `<span></span><span class="t-n"></span>`
    ;(b.firstChild as HTMLElement).textContent = t.name
    ;(b.lastChild as HTMLElement).textContent = String(i + 1).padStart(2, "0")
    b.addEventListener("click", () => {
      // choosing a track is a deliberate request to hear it, even if music was off
      started = true
      if (!wanted) { wanted = true; try { localStorage.setItem(KEY, "on") } catch { /* ignore */ } }
      audio.volume = 0
      playIndex(i)
      paint()
    })
    li.append(b)
    list.append(li)
  })
  const step = (d: number) => { started = true; if (!wanted) { wanted = true; try { localStorage.setItem(KEY, "on") } catch { /* ignore */ } } if (d > 0) playIndex(nextIndex()); else if (history.length) playIndex(history.pop()!, true); else playIndex(current >= 0 ? current : nextIndex(), true); paint() }
  document.getElementById("trk-next")?.addEventListener("click", () => step(1))
  document.getElementById("trk-prev")?.addEventListener("click", () => step(-1))
  const loopBtn = document.getElementById("trk-loop") as HTMLButtonElement
  loopBtn.addEventListener("click", () => { loop = !loop; loopBtn.setAttribute("aria-pressed", String(loop)) })

  const footer = document.querySelector(".footer") as HTMLElement | null
  const close = () => { panel.hidden = true; opener.setAttribute("aria-expanded", "false") }
  opener.addEventListener("click", () => {
    const open = panel.hidden
    if (open) panel.style.bottom = `${(footer?.offsetHeight ?? 56) + 8}px`
    panel.hidden = !open
    opener.setAttribute("aria-expanded", String(open))
    if (open) panel.querySelector<HTMLButtonElement>("button[aria-current], .tracks-list button")?.focus()
  })
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) { close(); opener.focus() } })
  document.addEventListener("pointerdown", (e) => { if (!panel.hidden && !panel.contains(e.target as Node) && e.target !== opener) close() })
}

export {}
