// Shared behaviour for the two header pickers (music, wallpaper). Each panel is a clip window sitting flush under the header,
// centred under its header button; the column of squares slides down out of the header and back into it. One opens at a time.

const all: { close: () => void; isOpen: () => boolean }[] = []

export function popover(opener: HTMLButtonElement, panel: HTMLElement) {
  const inner = panel.firstElementChild as HTMLElement
  const isOpen = () => panel.classList.contains("open")
  let timer = 0
  const close = () => {
    if (!isOpen()) return
    panel.classList.remove("open")
    opener.setAttribute("aria-expanded", "false")
    clearTimeout(timer)
    timer = window.setTimeout(() => { if (!isOpen()) panel.hidden = true }, 140)
  }
  const open = () => {
    for (const o of all) if (o.isOpen() && o.close !== close) o.close()
    clearTimeout(timer)
    panel.hidden = false
    const r = opener.getBoundingClientRect()
    const header = (document.querySelector(".header") as HTMLElement | null)?.getBoundingClientRect().bottom ?? r.bottom
    const w = panel.offsetWidth
    // overlap the header's bottom hairline by 1px: the panel's own background covers it, so the header reads as extending downward with no seam
    panel.style.top = `${header - 1}px`
    panel.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2))}px`
    inner.style.maxHeight = `${innerHeight - header - 12}px`
    void panel.offsetWidth // register the closed state so the transition runs
    panel.classList.add("open")
    opener.setAttribute("aria-expanded", "true")
    panel.querySelector<HTMLButtonElement>("button[aria-current], button[aria-pressed='true'], button")?.focus({ preventScroll: true })
  }
  opener.addEventListener("click", () => (isOpen() ? close() : open()))
  panel.addEventListener("keydown", (e) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return
    const items = [...panel.querySelectorAll<HTMLButtonElement>("button")]
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    const fwd = e.key === "ArrowDown"
    const to = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (at + (fwd ? 1 : -1) + items.length) % items.length
    e.preventDefault(); items[to].focus()
  })
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && isOpen()) { close(); opener.focus() } })
  document.addEventListener("pointerdown", (e) => { if (isOpen() && !panel.contains(e.target as Node) && !opener.contains(e.target as Node)) close() })
  // a persisted panel must not stay open across a page change
  document.addEventListener("astro:before-swap", close)
  const api = { close, isOpen }
  all.push(api)
  return api
}
