/* Shayari lines, Rekhta style: every line of a poem is stretched to the width of its longest line, so both edges run straight.
   The stretching itself is CSS (text-align-last: justify on each .misra, with at least 0.3em between words). This script does three small jobs:
   1. Short-line guard, decided per sher: if either line is under 70% of the poem width, or would need a gap wider than two ems, both lines of that sher are centered at their natural width instead of stretched.
   2. Fit: if the longest line is wider than the column, the type is scaled down (never below 14px) until it fits; the gap stays proportional.
   3. If even 14px will not fit (a phone, a long line), the poem is left as plain centered text that wraps.
   Each script (Devanagari, Roman) is measured on its own, shown or not, so switching scripts needs no re-measure. */
/* The short-line guard is switched off on purpose: every line is stretched to the longest line of the poem, whatever the gaps. To bring the guard back,
   set SHORT_BELOW to 0.7 (a line narrower than that share of the poem width counts as short) and MAX_GAP_EM to 2. */
const MAX_GAP_EM = Infinity
const SHORT_BELOW = 0
const MIN_GAP_EM = 0.3
const MIN_SIZE = 14

/* The poem sits on the middle of the page (between the left edge of the rail and the right edge of the panel), not on the middle of its own column,
   which is pulled left by the panel. It is nudged across by the difference, but never closer to the panel than 32px. */
function centre(piece: HTMLElement) {
  const cols = document.querySelector<HTMLElement>(".cols"), card = document.querySelector<HTMLElement>(".card"), cell = piece.querySelector<HTMLElement>(".cell")
  piece.style.removeProperty("--nudge")
  if (!cols || !card || !cell || innerWidth < 1024 || piece.dataset.cols === "2" || document.documentElement.hasAttribute("data-writing")) return
  const c = cols.getBoundingClientRect(), room = piece.getBoundingClientRect(), on = piece.querySelector<HTMLElement>("p.st.on"), w = parseFloat(on?.style.getPropertyValue("--w") ?? "") || cell.getBoundingClientRect().width
  if (!card.offsetParent) return
  const frame = (c.left + 32 + c.right - 32) / 2, mid = (room.left + room.right) / 2
  const nudge = Math.max(0, Math.min(frame - mid, card.getBoundingClientRect().left - 32 - (mid + w / 2)))
  piece.style.setProperty("--nudge", `${Math.round(nudge)}px`)
}

export function justify(scope: ParentNode = document) {
  scope.querySelectorAll<HTMLElement>('.piece[data-type="shayari"]').forEach((piece) => {
    const all = [...piece.querySelectorAll<HTMLElement>("p.st")]
    if (piece.dataset.cols === "2") { all.forEach((p) => { p.removeAttribute("data-fit"); p.style.removeProperty("--fit"); p.style.removeProperty("--w"); p.querySelectorAll(".misra").forEach((l) => l.removeAttribute("data-short")) }); centre(piece); return }
    const avail = piece.getBoundingClientRect().width
    // With the English open, the longest line of the script or of the English, whichever is longer, is the width of the whole poem:
    // the script lines and the English lines are all stretched to it.
    const showTr = piece.classList.contains("show-tr")
    const enLines = [...piece.querySelectorAll<HTMLElement>(".tr .misra")]
    const enMax = showTr ? Math.max(0, ...enLines.map((l) => { l.style.cssText = "width:max-content;text-align-last:auto"; const w = l.getBoundingClientRect().width; l.style.cssText = ""; return w })) : 0
    const widths = new Map<string, number>()
    const groups = new Map<string, HTMLElement[]>()
    all.forEach((p) => { const k = p.dataset.script ?? ""; groups.set(k, [...(groups.get(k) ?? []), p]) })
    groups.forEach((ps) => {
      const lines = ps.flatMap((p) => [...p.querySelectorAll<HTMLElement>(".misra")])
      const base = parseFloat(getComputedStyle(ps[0]).fontSize) || 17
      // measure at the natural size in justified mode (data-fit on), unstretched and unwrapped
      ps.forEach((p) => { p.dataset.fit = ""; p.style.removeProperty("--fit") })
      const natural = () => lines.map((l) => { l.style.cssText = "width:max-content;text-align-last:auto"; const w = l.getBoundingClientRect().width; l.style.cssText = ""; return w })
      let nat = natural(), W = Math.max(...nat, 1)
      let size = parseFloat(getComputedStyle(ps[0]).fontSize) || base
      if (W > avail) { // too wide: scale the type down, gaps and all, so the longest line just fits
        size = Math.floor(size * (avail / W) * 100) / 100
        if (size < MIN_SIZE) { ps.forEach((p) => { p.removeAttribute("data-fit"); p.style.removeProperty("--fit"); p.style.removeProperty("--w") }); lines.forEach((l) => l.removeAttribute("data-short")); return }
        ps.forEach((p) => p.style.setProperty("--fit", `${size}px`))
        nat = natural(); W = Math.max(...nat, 1)
      }
      const poem = Math.max(W, enMax)
      widths.set(ps[0].dataset.script ?? "", poem)
      ps.forEach((p) => p.style.setProperty("--w", `${poem}px`)) // one width for every sher of this script: the longest line of the poem (or of the English, when it is open)
      // short is decided per sher (one p.st), so a sher is either fully justified or fully centered:
      // short = a line under 70% of the poem width, or a line whose stretched gaps would pass 2em
      let k = 0
      ps.forEach((p) => {
        const mine = [...p.querySelectorAll<HTMLElement>(".misra")], from = k; k += mine.length
        const short = mine.some((l, n) => {
          const words = (l.textContent ?? "").trim().split(/\s+/).length // split on whitespace only: faiz-e-aam is one word
          const gap = words > 1 ? (poem - nat[from + n]) / (words - 1) / size + MIN_GAP_EM : 0 // in em; nat already holds the 0.3em minimum
          return nat[from + n] < SHORT_BELOW * poem || gap > MAX_GAP_EM
        })
        mine.forEach((l) => { if (short) l.setAttribute("data-short", ""); else l.removeAttribute("data-short") })
      })
    })
    // the English takes the width of the script on show
    const wOn = widths.get(piece.querySelector<HTMLElement>("p.st.on")?.dataset.script ?? "")
    piece.querySelectorAll<HTMLElement>(".tr p").forEach((p) => { if (wOn) p.style.setProperty("--w", `${wOn}px`); else p.style.removeProperty("--w") })
    centre(piece)
  })
}

let queued = false
const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; justify() }) }
addEventListener("resize", later)
document.addEventListener("astro:after-swap", () => justify()) // before the first paint of the new page, so the verse never visibly re-settles
document.addEventListener("astro:page-load", later)
if (document.readyState !== "loading") justify()
void document.fonts?.ready.then(later)
