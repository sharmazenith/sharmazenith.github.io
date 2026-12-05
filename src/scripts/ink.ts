/* Invisible ink on the postcard photo while you are inside a piece, like the effect in Messages: the picture is hidden under a swarm of glittering grains,
   and touching it sends the grains drifting off in a wave that uncovers the photo. A piece you have uncovered stays uncovered for the rest of the visit.
   Away from a piece, and with the photo already uncovered, nothing is drawn. Reduced motion: the grains sit still and the reveal is a plain fade. */
const still = matchMedia("(prefers-reduced-motion: reduce)")
const KEY = "ink-revealed"
const seen = (): string[] => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? "[]") } catch { return [] } }
const remember = (slug: string) => { try { sessionStorage.setItem(KEY, JSON.stringify([...new Set([...seen(), slug])])) } catch { /* private mode: it simply hides again next time */ } }

interface Grain { x: number; y: number; r: number; ph: number; sp: number; vx: number; vy: number; warm: number }
let ox = 0, oy = 0, mx = 0, my = 0, tx = 0, ty = 0, hv = 0, hvT = 0, raf = 0, slug = "", t0 = 0, revealAt = -1, grains: Grain[] = [], W = 0, H = 0, dpr = 1
const el = () => document.querySelector<HTMLCanvasElement>(".polaroid .ink")
const card = () => document.querySelector<HTMLElement>(".polaroid")
const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }

function size(c: HTMLCanvasElement) {
  dpr = Math.min(devicePixelRatio || 1, 1.5)
  W = c.clientWidth; H = c.clientHeight
  if (!W || !H) return false
  c.width = Math.round(W * dpr); c.height = Math.round(H * dpr)
  const n = Math.min(1500, Math.round((W * H) / 24))
  const r = Math.random
  grains = Array.from({ length: n }, () => ({ x: r() * W, y: r() * H, r: 0.5 + r() * 0.9, ph: r() * 6.283, sp: 0.5 + r() * 1.2, vx: (r() - 0.5) * 0.7, vy: (r() - 0.5) * 0.7, warm: r() }))
  return true
}

/* The reveal is not one wave: a scatter of soft patches opens from the touched spot, each drifting outward at its own pace after its own small delay, like ink
   soaking away unevenly. Patches are soft sprites rubbed out of the veil; the grains read the same patches, so they leave exactly where the veil thins. */
interface Patch { a: number; d: number; R: number; spread: number; delay: number; sp: number }
let blobs: Patch[] = [], sprite: HTMLCanvasElement | null = null
const spriteOf = () => {
  if (sprite) return sprite
  sprite = document.createElement("canvas"); sprite.width = sprite.height = 96
  const x = sprite.getContext("2d")!, g = x.createRadialGradient(48, 48, 0, 48, 48, 48)
  g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(0.5, "rgba(0,0,0,.9)"); g.addColorStop(1, "rgba(0,0,0,0)")
  x.fillStyle = g; x.fillRect(0, 0, 96, 96); return sprite
}
function makeBlobs() {
  const far = Math.max(Math.hypot(ox, oy), Math.hypot(W - ox, oy), Math.hypot(ox, H - oy), Math.hypot(W - ox, H - oy))
  const r = Math.random
  blobs = Array.from({ length: 46 }, () => ({ a: r() * 6.283, d: r(), R: far * (0.2 + r() * 0.3), spread: far * (0.15 + r() * 0.75), delay: Math.pow(r(), 1.6) * 0.4, sp: 0.6 + r() * 0.8 }))
}
function draw(now: number) {
  const c = el(); const ctx = c?.getContext("2d"); if (!c || !ctx || !W) return
  const t = (now - t0) / 1000
  const raw = revealAt < 0 ? 0 : Math.min(1, (now - revealAt) / 2400)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, W, H)
  ctx.globalCompositeOperation = "source-over"
  ctx.globalAlpha = 1
  ctx.fillStyle = "rgba(20,20,23,.94)"
  ctx.fillRect(0, 0, W, H)
  // where each patch is now: [x, y, radius]
  const live: number[] = []
  if (raw > 0) for (const b of blobs) {
    const q = smooth(0, 1, (raw - b.delay) / (0.45 + 0.1 * b.sp))
    if (q <= 0) continue
    const k = b.spread * q
    live.push(ox + Math.cos(b.a) * k + Math.sin(t * 1.3 + b.d * 9) * 4, oy + Math.sin(b.a) * k + Math.cos(t * 1.1 + b.d * 7) * 4, b.R * (0.15 + 0.85 * q))
  }
  const end = smooth(0.72, 1, raw) // whatever is left is let go at the very end
  if (live.length) {
    ctx.globalCompositeOperation = "destination-out"
    const sp = spriteOf()
    for (let i = 0; i < live.length; i += 3) ctx.drawImage(sp, live[i] - live[i + 2], live[i + 1] - live[i + 2], live[i + 2] * 2, live[i + 2] * 2)
    if (end > 0) { ctx.globalAlpha = end; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1 }
  }
  mx += (tx - mx) * 0.14; my += (ty - my) * 0.14; hv += (hvT - hv) * 0.08
  const HR = 56
  ctx.globalCompositeOperation = "source-over"
  for (const g of grains) {
    let cov = 0
    for (let i = 0; i < live.length; i += 3) { const d = Math.hypot(g.x - live[i], g.y - live[i + 1]) / live[i + 2]; if (d < 1) { const v = Math.min(1, (1 - d) / 0.5); if (v > cov) cov = v } }
    cov = Math.max(cov, end)
    const gone = 1 - smooth(0, 1, cov) // 1 = still covered
    const burst = cov > 0 && cov < 1 ? cov * (1 - cov) * 4 : 0
    const tw = 0.5 + 0.5 * Math.sin(t * g.sp + g.ph)
    const hx = g.x - mx, hy = g.y - my, hd = hv > 0.01 ? Math.hypot(hx, hy) : 1e9
    const h = hd < HR ? Math.pow(1 - hd / HR, 2) * hv * gone : 0
    const a = (0.1 + 0.55 * tw * tw) * gone + burst * 0.3 + h * 0.28
    if (a < 0.03) continue
    const away = (1 - gone) * 12, dx = g.x - ox, dy = g.y - oy, dl = Math.hypot(dx, dy) || 1
    const push = h > 0 && hd > 0.5 ? (h * 4) / hd : 0
    const x = g.x + hx * push + g.vx * away + (dx / dl) * away * 0.6 + Math.sin(t * 0.4 + g.ph) * 0.6
    const y = g.y + hy * push + g.vy * away + (dy / dl) * away * 0.6 - (1 - gone) * 4 + Math.cos(t * 0.35 + g.ph) * 0.6
    ctx.globalAlpha = Math.min(h > 0 ? 0.5 : 1, a)
    ctx.fillStyle = g.warm < 0.5 ? "#fff6de" : "#e2e8ff"
    const z = g.r * (1 + burst * 0.3 + h * 0.45) * 1.6
    ctx.fillRect(x - z / 2, y - z / 2, z, z)
  }
  ctx.globalAlpha = 1
}

function loop(now: number) {
  draw(now)
  if (revealAt >= 0 && now - revealAt > 2500) { done(); return }
  if (still.matches && revealAt < 0) return // grains sit still: one frame is enough
  raf = requestAnimationFrame(loop)
}

function done() {
  cancelAnimationFrame(raf); raf = 0
  const p = card(); if (p) { p.removeAttribute("data-ink"); p.removeAttribute("tabindex"); p.removeAttribute("role"); p.removeAttribute("aria-label") }
}

function reveal(e?: MouseEvent) {
  const p = card(); if (!p || p.dataset.ink !== "on" || revealAt >= 0) return
  remember(slug)
  if (still.matches) { // no travelling wave: let the veil fade
    const c = el(); if (c) { c.style.transition = "opacity .6s ease"; c.style.opacity = "0"; window.setTimeout(() => { done(); c.style.transition = ""; c.style.opacity = "" }, 650) }
    return
  }
  const c0 = el(), box = c0?.getBoundingClientRect()
  ox = e && box && (e.clientX || e.clientY) ? e.clientX - box.left : W / 2; oy = e && box && (e.clientX || e.clientY) ? e.clientY - box.top : H / 2
  hvT = 0
  makeBlobs()
  revealAt = performance.now()
  if (!raf) raf = requestAnimationFrame(loop)
}

function arm() {
  cancelAnimationFrame(raf); raf = 0; revealAt = -1; hvT = 0; hv = 0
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
  const begin = () => { if (!size(c)) return false; draw(performance.now()); raf = requestAnimationFrame(loop); return true }
  if (!begin()) requestAnimationFrame(begin) // drawn straight away where possible, so a hidden photo is never glimpsed first
}

/* Touch an uncovered photo again and the grains settle back over it, ready to be uncovered once more. */
function hideAgain() {
  const piece = document.querySelector<HTMLElement>(".piece[data-slug]"); const c = el(); if (!piece || !c || card()?.dataset.ink) return
  try { sessionStorage.setItem(KEY, JSON.stringify(seen().filter((x) => x !== piece.dataset.slug))) } catch { /* ignore */ }
  arm(); c.style.transition = "none"; c.style.opacity = "0"
  requestAnimationFrame(() => requestAnimationFrame(() => { c.style.transition = "opacity 1.2s ease"; c.style.opacity = "1"; window.setTimeout(() => { c.style.transition = "" }, 1300) }))
}
document.addEventListener("pointermove", (e) => {
  const c = el(); if (!c || card()?.dataset.ink !== "on" || revealAt >= 0) return
  const over = (e.target as HTMLElement | null)?.closest(".polaroid"); if (!over) { hvT = 0; return }
  const b = c.getBoundingClientRect(); tx = e.clientX - b.left; ty = e.clientY - b.top
  if (hvT === 0) { mx = tx; my = ty }
  hvT = 1
})
document.addEventListener("pointerleave", () => { hvT = 0 })
document.addEventListener("click", (e) => { if (!(e.target as HTMLElement | null)?.closest(".polaroid")) return; if (card()?.dataset.ink === "on") reveal(e); else hideAgain() })
document.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && (e.target as HTMLElement | null)?.matches?.(".polaroid[data-ink]")) { e.preventDefault(); reveal() } })
document.addEventListener("astro:after-swap", arm)
addEventListener("resize", () => { const c = el(); if (c && card()?.dataset.ink === "on") size(c) })
if (document.readyState !== "loading") arm()
