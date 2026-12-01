/* Invisible ink on the postcard photo while you are inside a piece, like the effect in Messages: the picture is hidden under a swarm of glittering grains,
   and touching it sends the grains drifting off in a wave that uncovers the photo. A piece you have uncovered stays uncovered for the rest of the visit.
   Away from a piece, and with the photo already uncovered, nothing is drawn. Reduced motion: the grains sit still and the reveal is a plain fade. */
const still = matchMedia("(prefers-reduced-motion: reduce)")
const KEY = "ink-revealed"
const seen = (): string[] => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? "[]") } catch { return [] } }
const remember = (slug: string) => { try { sessionStorage.setItem(KEY, JSON.stringify([...new Set([...seen(), slug])])) } catch { /* private mode: it simply hides again next time */ } }

interface Grain { x: number; y: number; r: number; ph: number; sp: number; vx: number; vy: number; warm: number }
let raf = 0, slug = "", t0 = 0, revealAt = -1, grains: Grain[] = [], W = 0, H = 0, dpr = 1
const el = () => document.querySelector<HTMLCanvasElement>(".polaroid .ink")
const card = () => document.querySelector<HTMLElement>(".polaroid")
const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }

function size(c: HTMLCanvasElement) {
  dpr = Math.min(devicePixelRatio || 1, 2)
  W = c.clientWidth; H = c.clientHeight
  if (!W || !H) return false
  c.width = Math.round(W * dpr); c.height = Math.round(H * dpr)
  const n = Math.round((W * H) / 7)
  const r = Math.random
  grains = Array.from({ length: n }, () => ({ x: r() * W, y: r() * H, r: 0.5 + r() * 0.9, ph: r() * 6.283, sp: 1.2 + r() * 3.2, vx: (r() - 0.5) * 0.9, vy: (r() - 0.5) * 0.9, warm: r() }))
  return true
}

function draw(now: number) {
  const c = el(); const ctx = c?.getContext("2d"); if (!c || !ctx || !W) return
  const t = (now - t0) / 1000
  const p = revealAt < 0 ? 0 : Math.min(1, (now - revealAt) / 1900) // 0 hidden .. 1 uncovered
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, W, H)
  // the veil over the picture: nearly opaque, eaten away by a soft diagonal wave once touched
  ctx.globalCompositeOperation = "source-over"
  ctx.fillStyle = "rgba(20,20,23,.94)"
  ctx.fillRect(0, 0, W, H)
  const front = p * 1.5 - 0.25 // the wave's position along the diagonal, from before the corner to past the far one
  if (p > 0) {
    ctx.globalCompositeOperation = "destination-out"
    const g = ctx.createLinearGradient(0, 0, W, H)
    const s = (v: number) => Math.min(1, Math.max(0, v))
    g.addColorStop(0, `rgba(0,0,0,${s((front - 0) / 0.25 + 0.0)})`)
    g.addColorStop(0.5, `rgba(0,0,0,${s((front - 0.5) / 0.25 + 0.5)})`)
    g.addColorStop(1, `rgba(0,0,0,${s((front - 1) / 0.25 + 1)})`)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
  }
  ctx.globalCompositeOperation = "source-over"
  for (const g of grains) {
    const d = (g.x / W + g.y / H) / 2 // how far along the diagonal this grain sits
    const gone = p > 0 ? smooth(front - 0.12, front + 0.14, d) : 1 // 1 = the wave has not reached it yet
    const burst = p > 0 ? Math.exp(-Math.pow((d - front) / 0.14, 2)) : 0 // grains right at the wave flare up as they leave
    const k = 1 - p > 0 ? gone : 0
    const tw = Math.pow(0.5 + 0.5 * Math.sin(t * g.sp + g.ph), 3)
    const a = (0.1 + 0.9 * tw) * k + burst * 0.9
    if (a < 0.02) continue
    const away = p > 0 ? (1 - gone) * 26 : 0
    const x = g.x + g.vx * away + Math.sin(t * 0.8 + g.ph) * 0.6
    const y = g.y + g.vy * away - (1 - gone) * 8 + Math.cos(t * 0.7 + g.ph) * 0.6
    ctx.fillStyle = g.warm < 0.5 ? `rgba(255,246,222,${Math.min(1, a)})` : `rgba(226,232,255,${Math.min(1, a)})`
    ctx.beginPath(); ctx.arc(x, y, g.r * (1 + burst * 0.8), 0, 6.283); ctx.fill()
  }
}

function loop(now: number) {
  draw(now)
  if (revealAt >= 0 && now - revealAt > 2000) { done(); return }
  if (still.matches && revealAt < 0) return // grains sit still: one frame is enough
  raf = requestAnimationFrame(loop)
}

function done() {
  cancelAnimationFrame(raf); raf = 0
  const p = card(); if (p) { p.removeAttribute("data-ink"); p.removeAttribute("tabindex"); p.removeAttribute("role"); p.removeAttribute("aria-label") }
}

function reveal() {
  const p = card(); if (!p || p.dataset.ink !== "on" || revealAt >= 0) return
  remember(slug)
  if (still.matches) { // no travelling wave: let the veil fade
    const c = el(); if (c) { c.style.transition = "opacity .6s ease"; c.style.opacity = "0"; window.setTimeout(() => { done(); c.style.transition = ""; c.style.opacity = "" }, 650) }
    return
  }
  revealAt = performance.now()
  if (!raf) raf = requestAnimationFrame(loop)
}

function arm() {
  cancelAnimationFrame(raf); raf = 0; revealAt = -1
  const p = card(), c = el(), piece = document.querySelector<HTMLElement>(".piece[data-slug]")
  if (!p || !c) return
  slug = piece?.dataset.slug ?? ""
  let hasPhoto = false
  try { hasPhoto = !!JSON.parse(piece?.dataset.card ?? "{}").photo } catch { /* no data: nothing to hide */ }
  if (!piece || !hasPhoto || seen().includes(slug)) { p.removeAttribute("data-ink"); p.removeAttribute("tabindex"); p.removeAttribute("role"); p.removeAttribute("aria-label"); return }
  p.dataset.ink = "on"
  p.tabIndex = 0; p.setAttribute("role", "button"); p.setAttribute("aria-label", "Reveal the photo")
  c.style.opacity = ""
  t0 = performance.now()
  requestAnimationFrame(() => { if (size(c)) raf = requestAnimationFrame(loop) })
}

document.addEventListener("click", (e) => { if ((e.target as HTMLElement | null)?.closest(".polaroid")) reveal() })
document.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && (e.target as HTMLElement | null)?.matches?.(".polaroid[data-ink]")) { e.preventDefault(); reveal() } })
document.addEventListener("astro:page-load", arm)
addEventListener("resize", () => { const c = el(); if (c && card()?.dataset.ink === "on") size(c) })
if (document.readyState !== "loading") arm()
