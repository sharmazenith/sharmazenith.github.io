// Background music. Loaded once by frame.ts, so it keeps playing across client-side navigation.
// Browsers block audio until the visitor interacts, so playback starts on the first click, tap or key.
// A visible footer button turns it off; the choice is remembered and never overridden.

const KEY = "music"
const TRACKS = Array.from({ length: 9 }, (_, i) => `/audio/music/ambient-0${i + 1}.mp3`)
const VOLUME = 0.35
const FADE_MS = 1800

function readPref(): boolean {
  try { return localStorage.getItem(KEY) !== "off" } catch { return true }
}
let wanted = readPref()
let started = false

// shuffled queue, reshuffled when exhausted; never repeats the track just played
let queue: string[] = []
let last = ""
function next(): string {
  if (!queue.length) {
    queue = [...TRACKS].sort(() => Math.random() - 0.5)
    if (queue[queue.length - 1] === last && queue.length > 1) queue.unshift(queue.pop()!)
  }
  last = queue.pop()!
  return last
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

function playNext() {
  audio.src = next()
  audio.play().then(() => fadeTo(VOLUME, FADE_MS)).catch(() => { /* blocked or no network: stay quiet, the next interaction retries */ started = false })
}
audio.addEventListener("ended", () => { if (wanted) playNext() })
// a broken file must not stall the playlist
audio.addEventListener("error", () => { if (wanted && started) setTimeout(playNext, 1500) })

function start() {
  if (started || !wanted) return
  started = true
  playNext()
}
for (const ev of ["pointerdown", "keydown", "touchend"]) addEventListener(ev, start, { passive: true })

const btn = document.getElementById("music") as HTMLButtonElement | null
function paint() {
  if (!btn) return
  btn.textContent = wanted ? "Music on" : "Music off"
  btn.setAttribute("aria-pressed", String(wanted))
}
paint()
btn?.addEventListener("click", () => {
  wanted = !wanted
  try { localStorage.setItem(KEY, wanted ? "on" : "off") } catch { /* private mode: lasts this visit */ }
  paint()
  if (!wanted) { fadeTo(0, 400, () => audio.pause()); return }
  if (started && audio.src) { void audio.play().then(() => fadeTo(VOLUME, 600)).catch(() => {}) } else { started = false; start() }
})

export {}
