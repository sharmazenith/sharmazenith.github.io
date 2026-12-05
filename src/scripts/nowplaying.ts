// Now playing: a compact block that exists only while Zenith is actually listening.
// It lives inside the persisted right panel, so this module runs once per session and the poll never restarts.

const np = document.getElementById("np")!
const link = document.getElementById("np-link") as HTMLAnchorElement
const cover = document.getElementById("np-cover") as HTMLImageElement
const titleEl = document.getElementById("np-title")!
const artistEl = document.getElementById("np-artist")!
const marq = document.getElementById("np-marq")!
const track = document.getElementById("np-track")!
const endpoint = np.dataset.endpoint ?? ""
const POLL = 5_000 // the Worker answers from a 4s memo, so this is as fresh as Spotify allows without a push channel
const FADE = 200

/* the Spotify mark in the ID card turns its own green while a song is playing */
function lamp(on: boolean) {
  document.querySelectorAll<HTMLAnchorElement>("[data-spotify]").forEach((a) => {
    a.toggleAttribute("data-playing", on)
    a.title = on ? "Spotify: playing now" : "Spotify"
    a.setAttribute("aria-label", a.title)
  })
}

interface Playing { isPlaying: boolean; title?: string; artist?: string; url?: string; cover?: string }
let visible = false
let hideTimer = 0
let timer = 0
let misses = 0 // consecutive failed checks; a network blip must not make it flicker away

/* Phone bar: if "Song · Artist" does not fit on its one line, scroll it slowly back and forth (24px/s,
   pausing at both ends). With reduced motion it stays still and ends in an ellipsis instead. */
const SPEED = 24
function fit() {
  if (document.documentElement.dataset.section !== "elsewhere" && !matchMedia("(max-width: 767px)").matches) { marq.classList.remove("scroll"); return }
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { marq.classList.remove("scroll"); return }
  const over = track.offsetWidth - marq.clientWidth // measured as it is, so a running scroll is never restarted by a re-check
  if (over > 1) {
    const shift = `${-over}px`
    if (marq.style.getPropertyValue("--shift") !== shift) { marq.style.setProperty("--shift", shift); marq.style.setProperty("--dur", `${Math.max(7, (over / SPEED) * 2 + 4)}s`) }
    marq.classList.add("scroll")
  } else marq.classList.remove("scroll")
}
/* Side panel (wide screens): a title or artist that is too long for the column slides slowly to its end, rests, and slides back, with soft edges.
   Short ones stay still and right-aligned. */
function fitLine(el: HTMLElement) {
  const still = matchMedia("(max-width: 767px)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches
  const inner = el.firstElementChild as HTMLElement | null
  const over = still || !inner ? 0 : inner.offsetWidth - el.clientWidth // measured as it is, so a running slide is never restarted by a re-check
  if (over > 1) {
    const shift = `${-over}px`
    if (el.style.getPropertyValue("--shift") !== shift) { el.style.setProperty("--shift", shift); el.style.setProperty("--dur", `${Math.max(7, over / 14 + 4)}s`) } // about 14px a second, with a rest at each end
    el.classList.add("scroll") // adding a class it already has changes nothing
  } else el.classList.remove("scroll")
}
const fitPanel = () => { fitLine(titleEl); fitLine(artistEl) }
const fitAll = () => { fit(); fitPanel() }
addEventListener("resize", fitAll)

/* The green glow: when a song starts playing live, a soft Spotify-green light settles in from the top-right corner, from behind the header
   down over the page. It rises slowly, rests and breathes, then lets go over a long tail, about ten seconds in all. It is a persisted,
   click-through layer, so it never blocks or re-mounts.
   The motion is a smooth curve sampled into many keyframes, so there are no visible turning points: a smootherstep rise, a slow breath while it rests,
   and a cosine tail that is still faintly there seconds after the main light is gone. */
const glow = document.getElementById("live-glow")
const smooth = (t: number) => t * t * t * (t * (6 * t - 15) + 10) // smootherstep: zero speed at both ends
function curve(total: number, rise: number, peak: number, tail: number) {
  // rise: fraction spent coming up; tail: how sharply the fade-out bends (higher = longer, softer lingering)
  const frames: { opacity: number; transform: string; offset: number }[] = []
  const N = 64
  for (let n = 0; n <= N; n++) {
    const t = n / N
    let o: number
    if (t < rise) o = smooth(t / rise)
    else { const u = (t - rise) / (1 - rise); o = (1 - 0.1 * Math.sin(u * Math.PI * 1.5)) * Math.pow(0.5 * (1 + Math.cos(Math.PI * u)), tail) } // a slow breath, then the tail
    const drift = smooth(t)
    frames.push({ offset: t, opacity: Math.max(0, Math.min(1, o)) * peak, transform: "" })
    frames[n].transform = `translate(${(6 - 9 * drift).toFixed(2)}%, ${(-6 + 9 * drift).toFixed(2)}%) scale(${(0.92 + 0.2 * smooth(Math.min(1, t * 1.15))).toFixed(3)})`
  }
  return { frames, total }
}
function shine() {
  if (!glow) return
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches
  const [wash, beam] = [...glow.children] as HTMLElement[]
  glow.getAnimations({ subtree: true }).forEach((a) => a.cancel())
  if (calm) { wash.animate([{ opacity: 0 }, { opacity: 0.7, offset: 0.3 }, { opacity: 0.7, offset: 0.7 }, { opacity: 0 }], { duration: 5000, easing: "ease-in-out" }); return }
  const a = curve(10500, 0.24, 1, 1.5), b = curve(11500, 0.3, 0.9, 1.7)
  wash.animate(a.frames, { duration: a.total, easing: "linear" })
  beam.animate(b.frames.map((f) => ({ ...f, transform: f.transform.replace(/translate\([^)]*\)\s*/, `rotate(${(-3 + 6 * f.offset).toFixed(2)}deg) `) })), { duration: b.total, delay: 500, easing: "linear", fill: "backwards" })
}
addEventListener("zenith:glow", shine) // lets the glow be previewed from the console: dispatchEvent(new Event("zenith:glow"))

function show(p: Playing) {
  link.href = p.url!
  cover.src = p.cover ?? ""
  cover.hidden = !p.cover
  titleEl.firstElementChild!.textContent = p.title!
  artistEl.firstElementChild!.textContent = p.artist ?? ""
  clearTimeout(hideTimer)
  lamp(true)
  if (visible) { requestAnimationFrame(fitAll); return }
  visible = true
  shine() // a song has just started: let the site breathe
  np.hidden = false
  void np.offsetWidth // let the browser register opacity 0 before fading to 1
  np.classList.add("on")
  requestAnimationFrame(fitAll)
}
function hide() {
  if (!visible) return
  visible = false
  lamp(false)
  np.classList.remove("on")
  hideTimer = window.setTimeout(() => { np.hidden = true }, FADE)
}

async function poll() {
  if (document.hidden || !endpoint) return
  try {
    const res = await fetch(endpoint, { cache: "no-store" })
    if (!res.ok) throw new Error(String(res.status))
    const p = (await res.json()) as Playing
    misses = 0
    const ok = p.isPlaying && p.title && typeof p.url === "string" && p.url.startsWith("https://open.spotify.com/")
    if (ok) show({ ...p, cover: p.cover?.startsWith("https://i.scdn.co/") ? p.cover : "" })
    else hide() // it goes away only when nothing is playing
  } catch {
    if (++misses >= 3) hide() // keep what is showing through a brief outage
  }
}

console.info("now-playing: started")
void poll()
timer = window.setInterval(poll, POLL)
document.addEventListener("visibilitychange", () => { if (!document.hidden) void poll() })
addEventListener("focus", () => void poll())
addEventListener("online", () => void poll())
void timer
export {}
