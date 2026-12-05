import { KEY_PACKS } from "./audio-manifest"
import { fetchAudio } from "./audio-protect"

// Each pack is one audio file with a start and end time for every key (the Mechvibes layout), so a key press plays its own slice.
export const KEYS = KEY_PACKS.map((p) => ({ id: p.id, label: p.label }))
const STORE = "typing-sound" // "off" | a pack id

export function getChoice(): string {
  let v: string | null = null
  try { v = localStorage.getItem(STORE) } catch { /* default */ }
  return v === "off" || KEY_PACKS.some((p) => p.id === v) ? (v as string) : KEY_PACKS[0].id // older saved values (mix, stick 1-7) fall back to the first pack
}
export function setChoice(v: string) {
  try { localStorage.setItem(STORE, v) } catch { /* lasts this visit */ }
}

let ctx: AudioContext | null = null
const buffers = new Map<string, AudioBuffer>()
const loading = new Map<string, Promise<void>>()
const packGain = new Map<string, number>() // one gain per pack: its loudest key lands at the ceiling, every other key keeps its natural, softer level

function context(): AudioContext | null {
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    ctx = new Ctor()
  }
  if (ctx.state === "suspended") void ctx.resume()
  return ctx
}

// No per-key normalising and no compressor: a soft press stays soft and a hard one stays hard, as recorded. Only the whole pack is scaled once.
function gainOf(buf: AudioBuffer): number {
  let peak = 0
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v } }
  return peak > 0 ? Math.min(1, 0.3 / peak) : 1
}

function load(id: string) {
  const c = context()
  const k = KEY_PACKS.find((x) => x.id === id)
  if (!c || !k || buffers.has(id) || loading.has(id)) return
  loading.set(id, fetchAudio(k.url).then((b) => c.decodeAudioData(b)).then((d) => { buffers.set(id, d) }).catch(() => { loading.delete(id) }))
}

/* one keystroke of a pack, to hear it when it is picked. Waits for the pack to arrive, so the very first click is heard too. */
let heard = 0
export async function audition(choice: string) {
  const mine = ++heard // only the latest pick is heard
  const c = context()
  if (choice === "off" || !c) return
  load(choice)
  await Promise.all([c.resume(), loading.get(choice)])
  if (mine === heard) tick(choice, "KeyA", true)
}

export function preload(choice = getChoice()) {
  if (choice !== "off") load(choice)
}

const LOUDNESS = 1.4 // all packs together, about 3 dB over the recorded ceiling; still far from clipping

/* play the slice for one key (event.code); a key the pack has no sound for plays the pack's letter sound instead */
export function tick(choice = getChoice(), code = "KeyA", strong = false) {
  if (choice === "off") return
  const c = context()
  if (!c || c.state !== "running") return
  const pack = KEY_PACKS.find((p) => p.id === choice)
  const buf = buffers.get(choice)
  if (!pack || !buf) { load(choice); return }
  const [t0, t1] = pack.defs[code] ?? pack.defs.KeyA ?? Object.values(pack.defs)[0]
  const from = t0 / 1000, len = Math.max(0.03, (t1 - t0) / 1000)
  if (!packGain.has(choice)) packGain.set(choice, gainOf(buf))
  const src = c.createBufferSource()
  src.buffer = buf
  src.playbackRate.value = 0.97 + Math.random() * 0.06
  const g = c.createGain()
  const level = LOUDNESS * (packGain.get(choice) ?? 1) * (pack.volume ?? 1) * ((strong ? 1.1 : 1) + Math.random() * 0.06)
  const now = c.currentTime
  g.gain.setValueAtTime(level, now)
  g.gain.setValueAtTime(level, now + Math.max(0, len / src.playbackRate.value - 0.008))
  g.gain.linearRampToValueAtTime(0, now + len / src.playbackRate.value) // no click where the slice ends
  src.connect(g)
  g.connect(c.destination)
  src.start(now, from, len)
}
