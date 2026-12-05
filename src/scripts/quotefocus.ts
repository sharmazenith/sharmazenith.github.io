// A quote is read where it is; there is nothing to open. A pointer brings one forward by hovering (CSS). A finger does it with a tap, and a second tap, or a tap elsewhere, lets the others back.
const focused = () => document.querySelector<HTMLElement>(".first-lines li.q[data-focus]")
document.addEventListener("click", (e) => {
  const t = e.target as Element
  if (t.closest(".q-admin") || !matchMedia("(hover: none)").matches) return
  const li = t.closest<HTMLElement>(".first-lines li.q"), was = focused()
  was?.removeAttribute("data-focus")
  if (li && li !== was && li.parentElement!.querySelectorAll("li.q").length > 1) li.setAttribute("data-focus", "") // a quote on its own has nothing to stand out from
})
export {}
