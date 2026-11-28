// Background music. Loaded once by frame.ts, so it keeps playing across client-side navigation.
// Browsers block audio until the visitor interacts, so playback starts on the first click, tap or key.
// Visitors can turn it off (remembered), and pick any track from the footer's Tracks panel.

import { MUSIC_URLS } from "./audio-manifest"
import { blobUrlFor } from "./audio-protect"
import { popover } from "./picker"

const KEY = "music"
const PICK_KEY = "music-pick" // the track the visitor chose on purpose; absent = shuffle
const NAMES = ["Low Tide Drift", "Fog Horizon", "Glacier Line", "Paper Lanterns", "Save Point", "Amber Hour", "Night Shift", "Thunderhead", "Velvet Basement"]
const FAVORITE = 4 // starred in the picker (Save Point)
const TRACKS = NAMES.map((name, i) => ({ url: MUSIC_URLS[i], name }))
// Loudness. A plain <audio> volume can only turn things down, and the files are quiet (measured integrated LUFS below),
// so playback goes through Web Audio: a per-track gain to a common level, a small low-shelf for body, and a limiter so
// boosted peaks cannot clip. The files themselves are untouched. If Web Audio is unavailable it falls back to element volume.
const LUFS = [-24.9, -16.5, -21.9, -19.8, -18.0, -19.6, -16.2, -17.8, -19.2]
const TARGET_LUFS = -14
const gainFor = (i: number) => 10 ** ((TARGET_LUFS - LUFS[i]) / 20)
const volumeFor = (i: number) => Math.min(1, 0.85 * 10 ** ((-17 - LUFS[i]) / 20)) // fallback only

let ctx: AudioContext | null = null
let gainNode: GainNode | null = null
function ensureGraph() {
  if (ctx) { if (ctx.state === "suspended") void ctx.resume(); return }
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return
    const c = new Ctor()
    const src = c.createMediaElementSource(audio)
    const shelf = c.createBiquadFilter()
    shelf.type = "lowshelf"; shelf.frequency.value = 140; shelf.gain.value = 2
    const g = c.createGain()
    const lim = c.createDynamicsCompressor()
    lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.12
    src.connect(shelf); shelf.connect(g); g.connect(lim); lim.connect(c.destination)
    ctx = c; gainNode = g
    if (c.state === "suspended") void c.resume()
  } catch { ctx = null; gainNode = null }
}
function setLevel(i: number) {
  if (gainNode) { gainNode.gain.value = gainFor(i); audio.volume = 1 } else audio.volume = volumeFor(i)
}

function readPref(): boolean {
  try { return localStorage.getItem(KEY) !== "off" } catch { return true }
}
let wanted = readPref()
let started = false
let loop = false // true once the visitor has chosen a track: that track repeats until they choose another or press Shuffle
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
const shuffleBtn = document.getElementById("trk-loop") as HTMLButtonElement | null
function savePick() {
  try { if (loop && current >= 0) localStorage.setItem(PICK_KEY, String(current)); else localStorage.removeItem(PICK_KEY) } catch { /* lasts this visit */ }
}
function setLoop(on: boolean) {
  loop = on
  audio.loop = on
  shuffleBtn?.setAttribute("aria-pressed", String(!on))
}
function paintList() {
  list?.querySelectorAll("button").forEach((b, i) => {
    if (i === current && wanted) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current")
  })
}

// Browsers only allow play() soon after a user gesture. Files are fetched and decrypted first, which takes a moment, so the
// element is "unlocked" inside the gesture with a tiny silent clip and real tracks are swapped in afterwards.
const SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA="
let unlocked = false
function unlock() {
  if (unlocked) return
  unlocked = true
  audio.src = SILENT
  audio.play().catch(() => { unlocked = false })
}
let reqId = 0

function playIndex(i: number, back = false, picked = false) {
  if (picked) setLoop(true)
  if (!back && current >= 0 && current !== i) history.push(current)
  current = i
  if (picked) savePick()
  queue = queue.filter((q) => q !== i)
  paintList()
  ensureGraph()
  unlock()
  const mine = ++reqId
  void blobUrlFor(TRACKS[i].url).then((src) => {
    if (mine !== reqId) return // a newer choice replaced this one while it was loading
    audio.src = src
    audio.currentTime = 0 // always from the beginning, including when the same track is picked again
    setLevel(i) // no fade-in: the song plays from its first sample, at full level
    return audio.play()
  }).catch(() => { if (mine === reqId) started = false /* blocked or offline: the next interaction retries */ })
}
// the header icon is the animated waveform only while a track is really playing
const headIcon = document.getElementById("pick-music")
const setPlaying = (on: boolean) => { if (on) headIcon?.setAttribute("data-playing", ""); else headIcon?.removeAttribute("data-playing") }
audio.addEventListener("playing", () => setPlaying(audio.src !== SILENT))
audio.addEventListener("pause", () => setPlaying(false))
audio.addEventListener("ended", () => setPlaying(false))
audio.addEventListener("ended", () => { if (audio.src === SILENT) return; if (wanted && !loop) playIndex(nextIndex()) }) // with audio.loop set, "ended" never fires for a chosen track
// a broken file must not stall the playlist
audio.addEventListener("error", () => { if (audio.src !== SILENT && wanted && started) setTimeout(() => playIndex(nextIndex()), 1500) })

function start(e?: Event) {
  // a click on the Tracks button or inside its panel is a track choice, handled there, so don't start a random one first
  if ((e?.target as Element | null)?.closest?.("#pick-music-panel, #pick-music")) return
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
  document.getElementById("music-off")?.setAttribute("aria-pressed", String(!wanted)) // the X in the picker is lit while music is off
  paintList()
}
function setWanted(on: boolean) {
  wanted = on
  try { localStorage.setItem(KEY, on ? "on" : "off") } catch { /* private mode: lasts this visit */ }
  paint()
  if (!on) { fadeTo(0, 400, () => audio.pause()); return }
  clearInterval(fadeTimer) // cancel a pending fade-out so it cannot pause the track we are about to resume
  if (started && audio.src) { ensureGraph(); setLevel(Math.max(current, 0)); void audio.play().catch(() => {}) } else { started = false; start() }
}
paint()
btn?.addEventListener("click", () => setWanted(!wanted))

// ---- track picker (header button, round numbered circles) ----
const opener = document.getElementById("pick-music") as HTMLButtonElement | null
const panel = document.getElementById("pick-music-panel") as HTMLElement | null
if (list && panel && opener) {
  TRACKS.forEach((t, i) => {
    const li = document.createElement("li")
    const b = document.createElement("button")
    b.type = "button"
    b.className = "pick-c"
    b.textContent = String(i + 1).padStart(2, "0")
    // names are not shown, only announced to screen readers
    b.setAttribute("aria-label", i === FAVORITE ? `${t.name}, favourite` : t.name)
    b.addEventListener("click", () => {
      // choosing a track is a deliberate request to hear it, even if music was off
      started = true
      if (!wanted) { wanted = true; try { localStorage.setItem(KEY, "on") } catch { /* ignore */ } }
      playIndex(i, false, true)
      paint()
    })
    li.append(b)
    list.append(li)
  })
  document.getElementById("music-off")?.addEventListener("click", () => setWanted(false))
  shuffleBtn!.addEventListener("click", () => { setLoop(!loop); savePick() }) // shuffle on = no pick; off = keep looping the current track
  // a track chosen on an earlier visit is the one that plays, and keeps playing: nothing shuffles it away
  try {
    const saved = Number(localStorage.getItem(PICK_KEY))
    if (localStorage.getItem(PICK_KEY) !== null && Number.isInteger(saved) && saved >= 0 && saved < TRACKS.length) { current = saved; setLoop(true) }
  } catch { /* storage blocked: shuffle */ }
  paintList()
  popover(opener, panel)
}

export {}
