// Audio is shipped encrypted under anonymous names (see scripts/protect-audio.mjs), so there is no .mp3 for a visitor to
// find in the page, the network list or the site's files. It is decrypted in memory and played from a blob URL.
// Honest limit: anything a browser can play can be captured by a determined person. This only stops casual saving.
import { AUDIO_KEY } from "./audio-manifest"

const hex = (h: string) => Uint8Array.from(h.match(/../g)!.map((b) => parseInt(b, 16)))
let keyP: Promise<CryptoKey> | null = null
const key = () => (keyP ??= crypto.subtle.importKey("raw", hex(AUDIO_KEY), "AES-CTR", false, ["decrypt"]))

export async function fetchAudio(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url, { cache: "force-cache" })
  if (!res.ok) throw new Error(`audio ${res.status}`)
  const buf = new Uint8Array(await res.arrayBuffer())
  return crypto.subtle.decrypt({ name: "AES-CTR", counter: buf.slice(0, 16), length: 64 }, await key(), buf.slice(16))
}

const blobs = new Map<string, string>()
export async function blobUrlFor(url: string): Promise<string> {
  const hit = blobs.get(url)
  if (hit) return hit
  const b = URL.createObjectURL(new Blob([await fetchAudio(url)], { type: "audio/mpeg" }))
  blobs.set(url, b)
  return b
}
