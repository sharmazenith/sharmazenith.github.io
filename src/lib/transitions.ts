// Elsewhere's page motion: only the room (the middle's content) fades. Everything persisted stays still.
const pair = {
  old: { name: "roomOut", duration: "70ms", easing: "linear", fillMode: "both" as const },
  new: { name: "roomIn", duration: "160ms", easing: "cubic-bezier(.2,.7,.2,1)", fillMode: "both" as const },
}
export const roomFade = { forwards: pair, backwards: pair }
