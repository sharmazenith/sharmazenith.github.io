// Persistent frame. The router keeps the header, left rail, right panel and footer as the same DOM nodes;
// this module runs once per session. Anything that depends on the current page is refreshed in update().

import "./sound"
import "./music"
import "./wallpaper"
import "./footer"
import "./nowplaying"
import "./admin"
import { navigate } from "astro:transitions/client"

const root = document.documentElement
const reduced = matchMedia("(prefers-reduced-motion: reduce)")
const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)

/* proof that the frame is never replaced: each persisted node gets a random id once, and it must never change */
for (const el of document.querySelectorAll("[data-astro-transition-persist]")) {
  if (!(el as HTMLElement).dataset.mountId) (el as HTMLElement).dataset.mountId = Math.random().toString(36).slice(2, 10)
}

/* theme */
const themeBtn = $("#theme") as HTMLButtonElement
const label = () => themeBtn.setAttribute("aria-label", root.dataset.theme === "dark" ? "switch to light theme" : "switch to dark theme")
themeBtn.addEventListener("click", () => {
  const next = root.dataset.theme === "dark" ? "light" : "dark"
  root.dataset.theme = next
  try { localStorage.setItem("theme", next) } catch { /* private mode: choice lasts for this visit */ }
  label()
})

/* write to me */
const writeBtn = $("#write") as HTMLButtonElement
const menu = $("#write-menu") as HTMLElement
const toast = $("#toast") as HTMLElement
let toastTimer = 0
const setMenu = (open: boolean) => { menu.hidden = !open; writeBtn.setAttribute("aria-expanded", String(open)) }
writeBtn.addEventListener("click", () => { toast.hidden = true; setMenu(menu.hidden === true) })
document.addEventListener("click", (e) => { if (!menu.hidden && !(e.target as Element).closest(".write")) setMenu(false) })
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menu.hidden) { setMenu(false); writeBtn.focus() } })
function say(text: string) {
  toast.textContent = text
  toast.hidden = false
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => { toast.hidden = true }, 2400)
}
document.getElementById("copy-email")?.addEventListener("click", async (e) => {
  const email = (e.currentTarget as HTMLElement).dataset.email ?? ""
  setMenu(false)
  try { await navigator.clipboard.writeText(email); say("Copied") }
  catch { say(`Couldn't copy. The email is ${email}`) }
})

/* before that: fold (delegated, because the middle is swapped) */
document.addEventListener("click", (e) => {
  const btn = (e.target as Element).closest<HTMLButtonElement>("[data-fold]")
  if (!btn) return
  const open = btn.getAttribute("aria-expanded") !== "true"
  btn.setAttribute("aria-expanded", String(open))
  document.getElementById(btn.dataset.fold!)?.setAttribute("data-open", String(open))
})

/* nav underline: slides between the two links */
function placeBar(animate: boolean) {
  const bar = document.getElementById("nav-bar") as HTMLElement
  const host = document.getElementById("nav") as HTMLElement
  const active = host.querySelector<HTMLElement>('[aria-current="page"]')
  if (!active) { bar.style.opacity = "0"; return }
  const h = host.getBoundingClientRect()
  const a = active.getBoundingClientRect()
  if (!animate || reduced.matches) bar.style.transition = "none"
  bar.style.width = `${a.width}px`
  bar.style.transform = `translateX(${a.left - h.left}px)`
  bar.style.opacity = "1"
  if (!animate || reduced.matches) { void bar.offsetWidth; bar.style.transition = "" }
}

/* writing index: the URL is the state. /elsewhere/<type>/... shows that filter; anything else shows All.
   The rail is persisted, so after each navigation this re-reads the path and updates it in place. */
const rail = $("#rail") as HTMLElement
const items = () => [...rail.querySelectorAll<HTMLLIElement>(".plist-rail li")]
const parts = () => location.pathname.split("/").filter(Boolean)
function currentFilter() {
  const [section, seg] = parts()
  return section === "elsewhere" && ["shayari", "notes", "essays", "quotes"].includes(seg) ? seg : "all"
}
function applyFilter() {
  const filter = currentFilter()
  let shown = 0
  for (const li of items()) {
    const show = filter === "all" || li.dataset.type === filter
    li.hidden = !show
    if (show) shown++
  }
  rail.querySelectorAll<HTMLAnchorElement>(".filters a").forEach((a) => {
    if (a.dataset.filter === filter) a.setAttribute("aria-current", "page")
    else a.removeAttribute("aria-current")
  })
  rail.querySelector<HTMLElement>(".rail-empty")!.hidden = shown > 0
}
function markSelected() {
  const [section, , slug] = parts()
  rail.querySelectorAll<HTMLAnchorElement>(".plist-rail a").forEach((a) => {
    if (section === "elsewhere" && slug && a.dataset.slug === slug) a.setAttribute("aria-current", "page")
    else a.removeAttribute("aria-current")
  })
}

/* English beside the verse: with the translation on, a piece splits into two columns (script left, English right), sher by sher.
   The two columns are sized to their longest lines, and one shared font size is worked out so that both longest lines fit on one line:
   no line ever wraps into two. The line height is a single value on both sides, so the lines sit level. If that would need a size below
   a readable minimum for the width we have, the piece keeps the stacked layout instead. */
import { justify } from "./justify"
import "./card"
const MIN_SIZE = 11
function fitColumns() {
  document.querySelectorAll<HTMLElement>(".piece").forEach((piece) => {
    const reset = () => { piece.removeAttribute("data-cols"); ["--sz", "--cols", "--lh"].forEach((v) => piece.style.removeProperty(v)) }
    const first = piece.querySelector<HTMLElement>(".sher")
    if (piece.dataset.type === "shayari") { reset(); return } // a shayari keeps its centred, justified poem with the English opening under each sher; the side-by-side layout is for other pieces
    if (!piece.classList.contains("show-tr") || !first || !piece.querySelector(".tr") || innerWidth < 768 || root.dataset.section !== "elsewhere") { reset(); return }
    // measured at one reference size for every script, shown or hidden, so switching Devanagari and Roman changes nothing but which one is visible
    piece.dataset.cols = "2"; piece.style.setProperty("--sz", "16px"); piece.style.setProperty("--cols", "minmax(0, 1fr) minmax(0, 1fr)"); piece.style.setProperty("--lh", "24px")
    const avail = first.querySelector<HTMLElement>(".cell")!.getBoundingClientRect().width + first.querySelector<HTMLElement>(".tr")!.getBoundingClientRect().width
    const widest = (sel: string) => {
      let w = 1
      piece.querySelectorAll<HTMLElement>(sel).forEach((p) => { p.style.width = "max-content"; w = Math.max(w, p.getBoundingClientRect().width); p.style.width = "" })
      return w / 16 // widest line, in em
    }
    const L = widest("p.st.var"), R = widest(".tr p")
    const size = Math.min(17, 0.985 * avail / (L + R)) // the one font size, in px, at which both longest lines fit
    if (size < MIN_SIZE) { reset(); return }
    piece.style.setProperty("--sz", `${size.toFixed(2)}px`)
    piece.style.setProperty("--cols", `minmax(0, ${(L * size).toFixed(1)}fr) minmax(0, ${(R * size).toFixed(1)}fr)`)
    piece.style.setProperty("--lh", `${Math.round(size * 1.75)}px`)
  })
}
addEventListener("resize", () => requestAnimationFrame(fitColumns))
void document.fonts?.ready.then(fitColumns)

/* script switcher: one choice, remembered, applied to every piece and to the index of first lines.
   Variants share one grid cell, so switching cross-fades in place and nothing moves. */
const SCRIPT = "script"
function applyScript() {
  let pref = ""
  try { pref = localStorage.getItem(SCRIPT) ?? "" } catch { /* default to first */ }
  document.querySelectorAll<HTMLElement>(".piece, [data-scripted]").forEach((box) => {
    const vars = [...box.querySelectorAll<HTMLElement>(".var")]
    if (vars.length === 0) return
    const keys = [...new Set(vars.map((v) => v.dataset.script))]
    const key = keys.includes(pref) ? pref : keys.includes("roman") ? "roman" : keys[0] // Roman is the default
    vars.forEach((v) => {
      const on = v.dataset.script === key
      v.classList.toggle("on", on)
      if (on) v.removeAttribute("aria-hidden"); else v.setAttribute("aria-hidden", "true")
    })
    document.querySelectorAll<HTMLButtonElement>(".switcher button[data-script]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.script === key))) // the switcher may sit in the side panel, outside the piece
  })
  justify() // each script has its own width
  fitColumns()
}

/* English translation: an on/off toggle, separate from the script choice, remembered. The state lives on .piece, never on <html>. */
const TRANSLATION = "translation"
const trOn = () => { try { return localStorage.getItem(TRANSLATION) === "on" } catch { return false } }
function applyTranslation() {
  const on = trOn()
  document.querySelectorAll<HTMLElement>(".piece").forEach((piece) => {
    piece.classList.toggle("show-tr", on)
  })
  document.querySelectorAll<HTMLButtonElement>("button[data-translate]").forEach((b) => b.setAttribute("aria-pressed", String(on)))
  justify() // the width of the poem depends on whether the English is open
  fitColumns()
}
function toggleTranslation() {
  try { localStorage.setItem(TRANSLATION, trOn() ? "off" : "on") } catch { /* lasts this visit */ }
  applyTranslation()
}
document.addEventListener("click", (e) => {
  const t = e.target as Element
  const b = t.closest<HTMLButtonElement>(".switcher button[data-script]")
  if (b) {
    try { localStorage.setItem(SCRIPT, b.dataset.script!) } catch { /* lasts this visit */ }
    applyScript()
    return
  }
  if (t.closest(".switcher button[data-translate]")) toggleTranslation()
})

/* Every shayari opens plain: Roman, no English. The reader's choice (Devanagari, English) holds while they are on that piece, and is dropped when a piece page loads. */
function openPlain() {
  if (!document.querySelector('.piece[data-type="shayari"]')) return
  try { localStorage.removeItem(SCRIPT); localStorage.removeItem(TRANSLATION) } catch { /* nothing remembered to drop */ }
}

/* keys on a piece page: left and right for prev and next, T for English, Esc back to the index */
document.addEventListener("keydown", (e) => {
  if (root.dataset.section !== "elsewhere" || !document.querySelector(".piece")) return
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
  const t = e.target as HTMLElement | null
  if (t && (t.closest("input, textarea, select") || t.isContentEditable)) return
  if (!(document.getElementById("write-menu") as HTMLElement | null)?.hidden) return
  if (document.querySelector("form.editor")) return // the admin editor is open
  const go = (rel: "prev" | "next") => { const a = document.querySelector<HTMLAnchorElement>(`a[rel=${rel}]`); if (a) { e.preventDefault(); void navigate(a.href) } }
  if (e.key === "ArrowLeft") go("prev")
  else if (e.key === "ArrowRight") go("next")
  else if (e.key === "t" || e.key === "T") { if (document.querySelector("button[data-translate]")) { e.preventDefault(); toggleTranslation() } }
  else if (e.key === "Escape") { e.preventDefault(); void navigate("/elsewhere/") }
})

/* home index: scroll the middle to a section, and highlight the one in view */
rail.addEventListener("click", (e) => {
  const a = (e.target as Element).closest<HTMLAnchorElement>("[data-spy]")
  if (!a) return
  e.preventDefault()
  document.getElementById(a.dataset.spy!)?.scrollIntoView({ behavior: reduced.matches ? "auto" : "smooth", block: "start" })
})
let spy: IntersectionObserver | undefined
function watchSections() {
  spy?.disconnect()
  const mid = document.getElementById("middle")
  const heads = [...document.querySelectorAll<HTMLElement>("#pane h2.sec[id]")]
  if (root.dataset.section !== "home" || !mid || heads.length === 0) return
  const mark = (id: string) => rail.querySelectorAll<HTMLAnchorElement>("[data-spy]").forEach((a) => (a.dataset.spy === id ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")))
  const scroller = innerWidth >= 1280 ? mid : null
  spy = new IntersectionObserver(() => {
    const top = (scroller ? scroller.getBoundingClientRect().top : 0) + 120
    let cur = heads[0].id
    for (const h of heads) if (h.getBoundingClientRect().top <= top) cur = h.id
    mark(cur)
  }, { root: scroller, threshold: [0, 1] })
  heads.forEach((h) => spy!.observe(h))
  ;(scroller ?? window).addEventListener("scroll", () => spy!.takeRecords(), { passive: true })
  mark(heads[0].id)
  const onScroll = () => {
    const top = (scroller ? scroller.getBoundingClientRect().top : 0) + 120
    let cur = heads[0].id
    for (const h of heads) if (h.getBoundingClientRect().top <= top) cur = h.id
    mark(cur)
  }
  ;(scroller ?? window).addEventListener("scroll", onScroll, { passive: true })
}

/* everything that depends on the current page, except the nav underline's slide */
function refresh() {
  document.querySelectorAll<HTMLAnchorElement>("#nav a[data-section]").forEach((a) => {
    if (a.dataset.section === root.dataset.section) a.setAttribute("aria-current", "page")
    else a.removeAttribute("aria-current")
  })
  label()
  applyFilter()
  markSelected()
  applyScript()
  applyTranslation()
  watchSections()
}
function update(animate: boolean) {
  refresh()
  placeBar(animate)
}

/* switching tabs quickly: a new click ends any page animation still running, so the screen never shows the old page while the new one is wanted */
document.addEventListener("astro:before-preparation", () => {
  try { for (const a of document.getAnimations()) a.finish() } catch { /* an animation that cannot finish is left to end by itself */ }
})

/* only the middle scrolls, so only the middle is sent back to the top. The window never scrolls on desktop. */
document.addEventListener("astro:after-swap", () => {
  const mid = document.getElementById("middle")
  if (mid) mid.scrollTop = 0
  openPlain()
  applyScript() // before first paint, so a remembered script never flashes the wrong one
  applyTranslation()
  refresh() // the index highlight, filters and selected row are right in the very first frame of the new page, not filled in after it
})
document.addEventListener("astro:page-load", () => placeBar(true)) // only the nav underline slides after the swap

openPlain()
update(false)
addEventListener("resize", () => placeBar(false))
document.fonts?.ready.then(() => placeBar(false))
