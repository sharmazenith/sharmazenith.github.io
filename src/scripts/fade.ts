/* The reading column scrolls under a pinned strip ("← Elsewhere" and the script switch). So the text does not run into them, it fades out as it reaches the strip:
   this keeps --fade on the text blocks, the distance from the top of the block to the strip's lower edge, and the CSS mask does the rest. Wide screens only. */
const wide = matchMedia("(min-width: 1024px)")
const STRIP = 44
let queued = false
function update() {
  queued = false
  const mid = document.querySelector<HTMLElement>(".middle")
  document.querySelectorAll<HTMLElement>(".piece :is(.stack, .body-text)").forEach((el) => {
    if (!mid || !wide.matches) { el.style.removeProperty("--fade"); return }
    const top = el.getBoundingClientRect().top - mid.getBoundingClientRect().top // where the block starts, inside the visible column
    el.style.setProperty("--fade", `${Math.round(STRIP - top)}px`)
  })
}
const later = () => { if (!queued) { queued = true; requestAnimationFrame(update) } }
document.addEventListener("scroll", later, { capture: true, passive: true }) // scroll does not bubble: capture the column's own
addEventListener("resize", later)
document.addEventListener("astro:page-load", later)
document.addEventListener("astro:after-swap", later)
if (document.readyState !== "loading") later()
