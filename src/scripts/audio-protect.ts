// Audio is shipped encrypted under anonymous names (see scripts/protect-audio.mjs), so there is no .mp3 for a visitor to
// find in the page, the network list or the site's files. It is decrypted in memory and played from a blob URL.
// Honest limit: anything a browser can play can be captured by a determined person. This only stops casual saving.
import { AUDIO_KEY } from "./audio-manifest"

const hex = (h: string) => Uint8Array.from(h.match(/../g)!.map((b) => parseInt(b, 16)))
let keyP: Promise<CryptoKey> | null = null
const key = () => (keyP ??= crypto.subtle.importKey("raw", hex(AUDIO_KEY), "AES-CTR", false, ["decrypt"]))

export async function fetchAudio(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const res = await fetch(url, { cache: "force-cache", signal })
  if (!res.ok) throw new Error(`audio ${res.status}`)
  const buf = new Uint8Array(await res.arrayBuffer())
  return crypto.subtle.decrypt({ name: "AES-CTR", counter: buf.slice(0, 16), length: 64 }, await key(), buf.slice(16))
}

const blobs = new Map<string, string>()
type Job = { done: Promise<string>; stop: AbortController; spare: boolean }
const pending = new Map<string, Job>() // a file on its way is never asked for twice
export const readyUrl = (url: string) => blobs.get(url)
/* resolves once nothing that someone is waiting to hear is still downloading */
export const quiet = () => Promise.allSettled([...pending.values()].filter((j) => !j.spare).map((j) => j.done))
/* spare: fetched ahead of need. A file someone is waiting for takes the whole connection: spare downloads are dropped for it. */
export function blobUrlFor(url: string, spare = false): Promise<string> {
  const hit = blobs.get(url)
  if (hit) return Promise.resolve(hit)
  let job = pending.get(url)
  if (!job) {
    const stop = new AbortController()
    const done = fetchAudio(url, stop.signal)
      .then((buf) => { const b = URL.createObjectURL(new Blob([buf], { type: "audio/mpeg" })); blobs.set(url, b); return b })
      .finally(() => { if (pending.get(url)?.stop === stop) pending.delete(url) })
    job = { done, stop, spare }
    pending.set(url, job)
  }
  if (!spare) {
    job.spare = false
    for (const [other, j] of pending) if (other !== url && j.spare) { pending.delete(other); j.stop.abort() }
  }
  return job.done
}
