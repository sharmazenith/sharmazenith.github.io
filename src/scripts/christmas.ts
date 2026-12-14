// The header control: Work (plain), Snow (plain plus falling snow) or Christmas (lights, snow, hat and footer scene).
// html[data-snow], html[data-christmas] and html[data-lights] drive everything from CSS; this sets them, remembers the choice, and eases the change.
// In the dark theme, pressing Christmas again turns the lights behind the page off and on.
// The header is part of the persistent frame, so this runs once.

const root = document.documentElement
const control = document.getElementById("season")
const reduced = matchMedia("(prefers-reduced-motion: reduce)")
type Mode = "work" | "snow" | "christmas"

// the snow is carried to each new page, and moving an element restarts its animation: put every flake back where it was
let falling: (CSSNumberish | null)[] = []
const flakes = () => [...document.querySelectorAll(".xsnow-flake")].map((f) => f.getAnimations()[0])
document.addEventListener("astro:before-swap", () => { falling = flakes().map((a) => a?.currentTime ?? null) })
document.addEventListener("astro:after-swap", () => flakes().forEach((a, i) => { if (a && falling[i] != null) a.currentTime = falling[i] }))

if (control) {
  const buttons = [...control.querySelectorAll<HTMLButtonElement>("button")]
  const current = (): Mode => (root.hasAttribute("data-christmas") ? "christmas" : root.hasAttribute("data-snow") ? "snow" : "work")
  const show = (mode: Mode) => {
    control.dataset.at = mode // the pill moves at once
    for (const b of buttons) {
      const on = b.dataset.mode === mode
      b.setAttribute("aria-checked", String(on))
      b.tabIndex = on ? 0 : -1
    }
    describe()
  }
  // in the dark theme the chosen Christmas tab is also the switch for the lights, and says so
  const xmasButton = buttons.find((b) => b.dataset.mode === "christmas")!
  const lightsOn = () => root.getAttribute("data-lights") === "on" // off until a visitor turns them on
  const isLightsSwitch = () => root.dataset.theme === "dark" && control.dataset.at === "christmas"
  function describe() {
    if (isLightsSwitch()) {
      xmasButton.setAttribute("aria-label", `Christmas, lights ${lightsOn() ? "on" : "off"}`)
      xmasButton.title = `Turn the lights ${lightsOn() ? "off" : "on"}`
    } else {
      xmasButton.removeAttribute("aria-label")
      xmasButton.removeAttribute("title")
    }
  }
  function toggleLights() {
    const on = !lightsOn()
    if (on) root.setAttribute("data-lights", "on")
    else root.removeAttribute("data-lights")
    try { if (on) localStorage.setItem("lights", "on"); else localStorage.removeItem("lights") } catch { /* lasts this visit */ }
    describe()
  }
  new MutationObserver(describe).observe(root, { attributeFilter: ["data-theme"] })
  // where a wallpaper is coming or going, the columns too: their text colours belong to the wallpaper
  const wallpapered = () => root.dataset.section === "elsewhere" && matchMedia("(min-width: 768px)").matches && !!localStorage.getItem("wallpaper")
  // what changes shape or appears with Christmas: it fades out, changes while unseen, and fades back (the background and snow cross fade by themselves)
  const changing = () => [...document.querySelectorAll<Element>(wallpapered() ? ".footer, .santa-hat, .cols" : ".footer, .santa-hat")]
  let busy = false

  async function choose(mode: Mode) {
    if (busy || mode === current()) return
    busy = true
    show(mode)
    const reshapes = (mode === "christmas") !== (current() === "christmas") && !reduced.matches
    const out = reshapes ? changing().map((el) => el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: "ease", fill: "forwards" })) : []
    await Promise.all(out.map((a) => a.finished.catch(() => {})))
    root.toggleAttribute("data-christmas", mode === "christmas")
    root.toggleAttribute("data-snow", mode !== "work")
    try { localStorage.setItem("season", mode) } catch { /* private mode: choice lasts for this visit */ }
    if (reshapes) for (const el of changing()) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 560, easing: "ease" })
    for (const a of out) a.cancel()
    busy = false
  }

  for (const b of buttons) b.addEventListener("click", () => {
    if (b === xmasButton && current() === "christmas" && isLightsSwitch()) toggleLights()
    else void choose(b.dataset.mode as Mode)
  })
  control.addEventListener("keydown", (e) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = buttons[(buttons.findIndex((b) => b.dataset.mode === current()) + step + buttons.length) % buttons.length]
    next.focus()
    void choose(next.dataset.mode as Mode)
  })
  show(current())
}
