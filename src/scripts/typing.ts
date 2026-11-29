// Typing sounds for the admin editor only. The admin picks one in the editor; the choice is saved in this browser.
// Sounds are decoded once into memory so a key press plays with no delay, with slight pitch and volume variation.

import { KEY_URLS } from "./audio-manifest"
import { fetchAudio } from "./audio-protect"

export const KEYS = KEY_URLS.map((url, i) => ({ id: String(i + 1), label: `Stick ${i + 1}`, url }))
const STORE = "typing-sound" // "off" | "mix" | "1".."7"

export function getChoice(): string {
  try { return localStorage.getItem(STORE) ?? "mix" } catch { return "mix" }
}
export function setChoice(v: string) {
  try { localStorage.setItem(STORE, v) } catch { /* lasts this visit */ }
}

let ctx: AudioContext | null = null
const buffers = new Map<string, AudioBuffer>()
const loading = new Map<string, Promise<void>>()

function context(): AudioContext | null {
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    ctx = new Ctor()
  }
  if (ctx.state === "suspended") void ctx.resume()
  return ctx
}

function load(id: string) {
  const c = context()
  const k = KEYS.find((x) => x.id === id)
  if (!c || !k || buffers.has(id) || loading.has(id)) return
  loading.set(id, fetchAudio(k.url).then((b) => c.decodeAudioData(b)).then((d) => { buffers.set(id, d) }).catch(() => { loading.delete(id) }))
}

export function preload(choice = getChoice()) {
  if (choice === "off") return
  for (const k of KEYS) if (choice === "mix" || choice === k.id) load(k.id)
}

export function tick(choice = getChoice(), strong = false) {
  if (choice === "off") return
  const c = context()
  if (!c || c.state !== "running") return
  const id = choice === "mix" ? KEYS[Math.floor(Math.random() * KEYS.length)].id : choice
  const buf = buffers.get(id)
  if (!buf) { load(id); return }
  const src = c.createBufferSource()
  src.buffer = buf
  src.playbackRate.value = 0.94 + Math.random() * 0.12
  const g = c.createGain()
  g.gain.value = (strong ? 0.9 : 0.5) + Math.random() * 0.15
  src.connect(g)
  g.connect(c.destination)
  src.start()
}
