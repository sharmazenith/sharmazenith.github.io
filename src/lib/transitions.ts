// Elsewhere's page motion: only the room (the middle's content) changes. The old page fades out, then the new one fades in with a
// small, slow rise. No shared elements glide or scale between pages (that read as a jittery zoom), and everything persisted stays still.
const pair = {
  old: { name: "roomOut", duration: "150ms", easing: "cubic-bezier(.4,0,1,1)", fillMode: "both" as const },
  new: { name: "roomIn", duration: "420ms", easing: "cubic-bezier(.2,.7,.2,1)", delay: "130ms", fillMode: "both" as const },
}
export const roomFade = { forwards: pair, backwards: pair }
