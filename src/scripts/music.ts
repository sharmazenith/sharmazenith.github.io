// Background music. Loaded once by frame.ts, so it keeps playing across client-side navigation.
// Browsers block audio until the visitor interacts, so playback starts on the first click, tap or key.
// Visitors can turn it off (remembered), and pick any track from the header's music panel.
// There are two playlists: the everyday tracks, and the carols while Christmas is chosen (html[data-christmas]).

import { MUSIC_URLS, CAROL_URLS } from "./audio-manifest"
import { blobUrlFor, readyUrl, quiet } from "./audio-protect"
import { popover } from "./picker"

const KEY = "music"

type Deck = {
  label: string
  tracks: { url: string; name: string }[]
  lufs: number[] // measured integrated loudness of each file
  target: number // the level they are brought to
  pickKey: string // the track the visitor chose on purpose; absent = shuffle
  favorite: number // starred in the picker, -1 = none
  current: number
  loop: boolean // true once the visitor has chosen a track: that track repeats until they choose another or press Shuffle
  queue: number[]
  at: number // where the current track was when this playlist was left, so it carries on from there
  warmedAll: boolean
}
const deckOf = (urls: string[], names: string[], rest: Pick<Deck, "label" | "lufs" | "target" | "pickKey" | "favorite">): Deck =>
  ({ ...rest, tracks: urls.map((url, i) => ({ url, name: names[i] ?? `Track ${i + 1}` })), current: -1, loop: false, queue: [], at: 0, warmedAll: false })

const everyday = deckOf(MUSIC_URLS, ["Low Tide Drift", "Fog Horizon", "Glacier Line", "Paper Lanterns", "Save Point", "Amber Hour", "Night Shift", "Thunderhead", "Velvet Basement", "Slow Harbour"], {
  label: "Music tracks", pickKey: "music-pick", favorite: 4, target: -14,
  lufs: [-24.9, -16.5, -21.9, -19.8, -18.0, -19.6, -16.2, -17.8, -19.2, -8.4],
})
// in the same order as the file names in audio-src/carols/
const carols = deckOf(CAROL_URLS, ["Carol of the Bells", "The First Noel", "O Christmas Tree", "Silent Night", "We Wish You a Merry Christmas"], {
  label: "Christmas carols", pickKey: "music-pick-carol", favorite: -1, target: -16, // a touch softer: they are fuller recordings
  lufs: [-17.3, -14.8, -18.1, -19.5, -12.6],
})
const root = document.documentElement
const chosenDeck = () => (carols.tracks.length && root.hasAttribute("data-christmas") ? carols : everyday)
let deck = chosenDeck()

// Loudness. A plain <audio> volume can only turn things down, and the files are quiet, so playback goes through Web Audio:
// a per-track gain to a common level, a small low-shelf for body, and a limiter so boosted peaks cannot clip.
// The files themselves are untouched. If Web Audio is unavailable it falls back to element volume.
const gainFor = (d: Deck, i: number) => 10 ** ((d.target - (d.lufs[i] ?? d.target)) / 20)
const volumeFor = (d: Deck, i: number) => Math.min(1, 0.85 * 10 ** ((d.target - 3 - (d.lufs[i] ?? d.target)) / 20)) // fallback only

// Two players, so one song can fade in while the last one fades out. "active" is the one being listened to.
type Player = {
  el: HTMLAudioElement
  gain: GainNode | null
  timer: number
  on: { deck: Deck; i: number } | null // the track it is holding
  turned: boolean // the next song has already been started over the end of this one
}
const makePlayer = (): Player => {
  const el = new Audio()
  el.preload = "none"
  return { el, gain: null, timer: 0, on: null, turned: false }
}
const players = [makePlayer(), makePlayer()]
let active = players[0]
const other = (p: Player) => (p === players[0] ? players[1] : players[0])

let ctx: AudioContext | null = null
function ensureGraph() {
  if (ctx) { if (ctx.state === "suspended") void ctx.resume(); return }
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return
    const c = new Ctor()
    const shelf = c.createBiquadFilter()
    shelf.type = "lowshelf"; shelf.frequency.value = 140; shelf.gain.value = 2
    const lim = c.createDynamicsCompressor()
    lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.12
    shelf.connect(lim); lim.connect(c.destination)
    for (const p of players) {
      const g = c.createGain()
      c.createMediaElementSource(p.el).connect(g)
      g.connect(shelf)
      p.gain = g
    }
    ctx = c
    if (c.state === "suspended") void c.resume()
  } catch { ctx = null; for (const p of players) p.gain = null }
}
const levelOf = (p: Player, d: Deck, i: number) => (p.gain ? gainFor(d, i) : volumeFor(d, i))
function hush(p: Player) { clearTimeout(p.timer); clearInterval(p.timer) }
function setLevel(p: Player, v: number) {
  hush(p)
  if (p.gain) { p.gain.gain.cancelScheduledValues(0); p.gain.gain.value = v; p.el.volume = 1 } else p.el.volume = Math.max(0, Math.min(1, v))
}
/* a smooth change of level. Through Web Audio where there is one: it runs on the audio clock, and iPhone ignores element volume */
function ramp(p: Player, to: number, ms: number, done?: () => void) {
  hush(p)
  if (p.gain && ctx) {
    const g = p.gain.gain, t = ctx.currentTime, from = g.value
    g.cancelScheduledValues(t)
    g.setValueAtTime(from, t)
    g.linearRampToValueAtTime(to, t + ms / 1000)
    if (done) p.timer = window.setTimeout(done, ms + 30)
    return
  }
  const from = p.el.volume, t0 = performance.now()
  p.timer = window.setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / ms)
    p.el.volume = Math.max(0, Math.min(1, from + (to - from) * k))
    if (k >= 1) { clearInterval(p.timer); done?.() }
  }, 30)
}

function readPref(): boolean {
  try { return localStorage.getItem(KEY) !== "off" } catch { return true }
}
let wanted = readPref()
let started = false
let asked: { deck: Deck; i: number } | null = null // the last track we set out to play

// shuffled queue of indexes, reshuffled when exhausted; never repeats the track just played
function peekIndex(d = deck): number {
  if (!d.queue.length) {
    const q = d.tracks.map((_, i) => i)
    for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [q[i], q[j]] = [q[j], q[i]] }
    if (q[q.length - 1] === d.current && q.length > 1) q.unshift(q.pop()!)
    d.queue = q
  }
  return d.queue[d.queue.length - 1]
}
function nextIndex(): number { peekIndex(); return deck.queue.pop()! }

// No waiting on the network: a track is fetched before it is wanted. The first one as soon as the page has loaded, the next one
// while this one plays, and all of them once the picker is opened. Not on a connection that asks to save data.
const thrifty = () => { const c = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection; return !!c && (!!c.saveData || /2g/.test(c.effectiveType ?? "")) }
const warm = async (d: Deck, i: number) => { if (thrifty()) return; await quiet(); await blobUrlFor(d.tracks[i].url, true).catch(() => { /* dropped or offline: it is fetched again when played */ }) }
async function warmAll() {
  const d = deck
  if (d.warmedAll) return
  d.warmedAll = true
  for (let i = 0; i < d.tracks.length; i++) {
    if (d !== deck) { d.warmedAll = false; return } // the other playlist is wanted now: stop spending the connection on this one
    await warm(d, i) // one at a time, so a track picked meanwhile is not starved
  }
}

/* the track a playlist would play if it were chosen now: carols are always a fresh random one, the others carry on */
const upcoming = (d: Deck) => (d !== carols && d.current >= 0 ? d.current : peekIndex(d))
/* while a song plays, have the next one ready, and one from the other playlist, so neither a new song nor a switch waits */
async function lineUp() {
  const d = deck, o = d === carols ? everyday : carols
  if (!d.loop) await warm(d, peekIndex(d))
  if (o.tracks.length) await warm(o, upcoming(o))
}

const trackList = document.getElementById("tracks-list")
const shuffleBtn = document.getElementById("trk-loop") as HTMLButtonElement | null
function savePick() {
  try { if (deck.loop && deck.current >= 0) localStorage.setItem(deck.pickKey, String(deck.current)); else localStorage.removeItem(deck.pickKey) } catch { /* lasts this visit */ }
}
function setLoop(on: boolean) {
  deck.loop = on
  for (const p of players) p.el.loop = on && p === active && p.on?.deck === deck
  shuffleBtn?.setAttribute("aria-pressed", String(!on))
}
function paintList() {
  trackList?.querySelectorAll("button").forEach((b, i) => {
    if (i === deck.current && wanted) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current")
  })
}

// Browsers only allow play() soon after a user gesture. Files are fetched and decrypted first, which takes a moment, so both
// players are "unlocked" inside the gesture with a tiny silent clip and real tracks are swapped in afterwards.
const SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA="
let unlocked = false
function unlock() {
  if (unlocked) return
  unlocked = true
  for (const p of players) {
    if (p.on) continue
    p.el.loop = false // the silent clip must never loop: an empty file on repeat bogs the browser down until the real one lands
    p.el.src = SILENT
    p.el.play().catch((e) => { if ((e as Error)?.name !== "AbortError") unlocked = false }) // AbortError: the real track took its place
  }
}
let reqId = 0
let loading = false // a track has been asked for and is not playing yet

const END_FADE = 2 // seconds: how far the next song overlaps the end of this one

/* from: where in the track to begin. fadeIn: milliseconds, 0 starts at full level. fadeOut: how long the old song takes to leave */
function playIndex(i: number, { picked = false, from = 0, fadeIn = 0, fadeOut = 300 } = {}) {
  const d = deck
  if (picked) setLoop(true)
  d.current = i
  if (picked) savePick()
  d.queue = d.queue.filter((q) => q !== i)
  asked = { deck: d, i }
  paintList()
  ensureGraph()
  const mine = ++reqId
  loading = true
  const failed = () => { if (mine === reqId) { loading = false; started = false /* blocked or offline: the next interaction retries */ } }
  const go = (src: string) => {
    if (mine !== reqId || !wanted) return // a newer choice replaced this one while it was loading, or music was turned off
    const old = active
    const audible = !!old.on && !old.el.paused && !old.el.ended
    const p = audible ? other(old) : old
    const begin = () => {
      if (mine !== reqId || !wanted) return
      hush(p)
      p.on = { deck: d, i }
      p.turned = false
      p.el.src = src
      p.el.loop = d.loop
      p.el.currentTime = from // the beginning, except when a playlist carries on where it was left
      if (from) p.el.addEventListener("loadedmetadata", () => { if (p.on?.deck === d && p.on.i === i) p.el.currentTime = from }, { once: true }) // older iPhones ignore it until now
      setLevel(p, fadeIn ? 0 : levelOf(p, d, i)) // a chosen track plays from its first sample, at full level
      active = p
      loading = false
      p.el.play().then(() => {
        if (active !== p || !wanted) return
        if (fadeIn) ramp(p, levelOf(p, d, i), fadeIn)
        if (audible && old !== p) ramp(old, 0, fadeOut, () => old.el.pause()) // only now that the new one is sounding
        void lineUp()
      }).catch((e) => { if ((e as Error)?.name !== "AbortError") { if (audible) active = old; started = false } })
    }
    // the spare player may still be fading out an earlier song: take that down quickly first, so it never clicks
    if (p.on && !p.el.paused) ramp(p, 0, 40, begin)
    else begin()
  }
  const here = readyUrl(d.tracks[i].url)
  if (here) { go(here); return } // already here: it starts inside the tap itself
  unlock()
  void blobUrlFor(d.tracks[i].url).then(go).catch(failed)
}
const playNext = () => playIndex(deck.current >= 0 && deck.loop ? deck.current : nextIndex())

// the header icon is the animated waveform only while a track is really playing
const headIcon = document.getElementById("pick-music")
const setPlaying = (on: boolean) => { if (on) headIcon?.setAttribute("data-playing", ""); else headIcon?.removeAttribute("data-playing") }
for (const p of players) {
  const mine = () => p === active && p.el.src !== SILENT
  p.el.addEventListener("playing", () => { if (mine()) setPlaying(true) })
  p.el.addEventListener("pause", () => { if (mine()) setPlaying(false) })
  // the next song starts over the last moments of this one, so there is never a gap between them
  p.el.addEventListener("timeupdate", () => {
    if (!mine() || p.turned || loading || !wanted || deck.loop || p.on?.deck !== deck || !(p.el.duration - p.el.currentTime <= END_FADE)) return
    p.turned = true
    playIndex(nextIndex(), { fadeIn: 500, fadeOut: END_FADE * 1000 })
  })
  p.el.addEventListener("ended", () => { if (mine()) { setPlaying(false); if (wanted && !deck.loop && !loading) playIndex(nextIndex()) } }) // with loop set, "ended" never fires for a chosen track
  // a broken file must not stall the playlist
  p.el.addEventListener("error", () => { if (mine() && wanted && started) setTimeout(() => playIndex(nextIndex()), 1500) })
}

function start(e?: Event) {
  // a click on the Tracks button or inside its panel is a track choice, handled there, so don't start a random one first
  const at = e?.target as Element | null
  if (at?.closest?.("#pick-music-panel, #pick-music")) return
  if (started || !wanted) return
  started = true
  ensureGraph()
  unlock()
  // a first tap on work / snow / christmas that changes the playlist: the gesture is claimed here, and changeDeck starts the
  // new playlist the moment it changes (the timer is only for a key press that turns out to change nothing)
  const mode = at?.closest<HTMLElement>("#season [data-mode]")?.dataset.mode
  if (mode && (mode === "christmas") !== (deck === carols)) { window.setTimeout(() => { if (wanted && !asked) playNext() }, 500); return }
  playIndex(deck.current >= 0 ? deck.current : nextIndex())
}
// A finger counts as a gesture when it lifts, not when it lands (iPhone refuses to play on touch down); a mouse counts on press.
addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") start(e) }, { passive: true })
for (const ev of ["pointerup", "touchend", "keydown"]) addEventListener(ev, start, { passive: true })

const btn = document.getElementById("music") as HTMLButtonElement | null
function paint() {
  if (btn) { btn.textContent = wanted ? "Music on" : "Music off"; btn.setAttribute("aria-pressed", String(wanted)) }
  document.getElementById("music-off")?.setAttribute("aria-pressed", String(!wanted)) // the X in the picker is lit while music is off
  paintList()
}
function setWanted(on: boolean) {
  wanted = on
  try { localStorage.setItem(KEY, on ? "on" : "off") } catch { /* private mode: lasts this visit */ }
  paint()
  if (!on) {
    reqId++ // whatever is still loading is no longer wanted
    loading = false
    for (const p of players) ramp(p, 0, 400, () => p.el.pause())
    return
  }
  const p = active, held = p.on
  if (started && held && held.deck === deck) {
    ensureGraph()
    for (const q of players) if (q !== p) q.el.pause()
    setLevel(p, 0)
    void p.el.play().then(() => ramp(p, levelOf(p, held.deck, held.i), 400)).catch(() => {})
  } else if (started) { ensureGraph(); unlock(); playNext() } // the playlist changed while music was off
  else start()
}
paint()
btn?.addEventListener("click", () => setWanted(!wanted))

// ---- track picker (header button, round numbered circles) ----
const opener = document.getElementById("pick-music") as HTMLButtonElement | null
const panel = document.getElementById("pick-music-panel") as HTMLElement | null
/* one numbered circle for each track of the playlist in use */
function renderPicker() {
  if (!trackList || !panel) return
  panel.setAttribute("aria-label", deck.label)
  trackList.replaceChildren(...deck.tracks.map((t, i) => {
    const li = document.createElement("li")
    const b = document.createElement("button")
    b.type = "button"
    b.className = "pick-c"
    b.textContent = String(i + 1).padStart(2, "0")
    // names are not shown, only announced to screen readers
    b.setAttribute("aria-label", i === deck.favorite ? `${t.name}, favourite` : t.name)
    b.addEventListener("click", () => {
      // choosing a track is a deliberate request to hear it, even if music was off
      started = true
      if (!wanted) { wanted = true; try { localStorage.setItem(KEY, "on") } catch { /* ignore */ } }
      ensureGraph()
      unlock()
      playIndex(i, { picked: true })
      paint()
    })
    li.append(b)
    return li
  }))
  shuffleBtn?.setAttribute("aria-pressed", String(!deck.loop))
  paintList()
}

/* Christmas was chosen or left: move to the other playlist. The old song keeps playing until the new one has arrived, then
   one fades into the other. Christmas always starts a random carol; the everyday tracks carry on where they were left. */
function changeDeck() {
  const next = chosenDeck()
  if (next === deck) return
  if (active.on?.deck === deck) deck.at = active.el.ended ? 0 : active.el.currentTime
  deck = next
  if (deck === carols) {
    deck.loop = false
    try { localStorage.removeItem(deck.pickKey) } catch { /* ignore */ }
  }
  reqId++ // whatever was loading for the old playlist is no longer wanted
  loading = false
  renderPicker()
  if (!(started && wanted)) { if (wanted) void warm(deck, upcoming(deck)); return }
  const resume = deck !== carols && deck.current >= 0
  playIndex(resume ? deck.current : nextIndex(), { from: resume ? deck.at : 0, fadeIn: 1100, fadeOut: 1400 })
}
new MutationObserver(changeDeck).observe(root, { attributeFilter: ["data-christmas"] })

if (trackList && panel && opener) {
  document.getElementById("music-off")?.addEventListener("click", () => setWanted(false))
  shuffleBtn!.addEventListener("click", () => { setLoop(!deck.loop); savePick() }) // shuffle on = no pick; off = keep looping the current track
  // a track chosen on an earlier visit is the one that plays, and keeps playing: nothing shuffles it away
  for (const d of [everyday, carols]) {
    try {
      const saved = localStorage.getItem(d.pickKey), n = Number(saved)
      if (saved !== null && Number.isInteger(n) && n >= 0 && n < d.tracks.length) { d.current = n; d.loop = true }
    } catch { /* storage blocked: shuffle */ }
  }
  renderPicker()
  popover(opener, panel)
  opener.addEventListener("click", () => void warmAll())
}

// a carol is fetched as soon as someone reaches for the Christmas button, so it is there by the time they press it
const xmasButton = document.querySelector('#season [data-mode="christmas"]')
for (const ev of ["pointerenter", "pointerdown", "focus"]) xmasButton?.addEventListener(ev, () => { if (wanted && deck !== carols && carols.tracks.length) void warm(carols, peekIndex(carols)) })

// the track that will play first is fetched once the page itself is in
const warmFirst = () => { if (wanted) void warm(deck, deck.current >= 0 ? deck.current : peekIndex()) }
if (document.readyState === "complete") warmFirst(); else addEventListener("load", warmFirst, { once: true })

export {}
