/* Keeps this checkout level with GitHub's main, without ever touching work that is only here.
   - No commits here that GitHub lacks: move to GitHub's main (fast-forward only), so an editor save or a merged pull request shows up on localhost.
     Uncommitted edits do not stop this: git carries them across, and only if an incoming change overlaps a file you are editing does it refuse (and say which).
   - Commits here that GitHub lacks: localhost is ahead, because you are developing. Leave everything alone and say so.
   It never discards, resets or force-moves anything. */
import { execFileSync } from "node:child_process"

const git = (...a) => execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()

export function sync(log = console.log) {
  try {
    try { git("fetch", "--quiet", "origin", "main") } catch { return log("[sync] offline or GitHub unreachable; left as is") }
    const ahead = Number(git("rev-list", "--count", "origin/main..HEAD"))
    const behind = Number(git("rev-list", "--count", "HEAD..origin/main"))
    const branch = git("rev-parse", "--abbrev-ref", "HEAD")
    if (ahead > 0) return log(`[sync] localhost is ahead (${ahead} commit${ahead > 1 ? "s" : ""} not on GitHub); not touching it${behind ? `. GitHub has ${behind} newer commit${behind > 1 ? "s" : ""} waiting` : ""}`)
    if (behind === 0 && branch === "main") return
    const before = git("rev-parse", "--short", "HEAD")
    const move = () => { if (branch !== "main") git("checkout", "--quiet", "main"); git("merge", "--ff-only", "--quiet", "origin/main") }
    try { move() } catch {
      // an edit of yours overlaps something that came in: set your uncommitted edits aside, move, and put them back
      if (git("status", "--porcelain") === "") return log("[sync] could not move to GitHub's main; left as is")
      git("stash", "push", "--include-untracked", "--quiet", "-m", "sync: edits set aside")
      try { move() } catch (e) { git("stash", "pop", "--quiet"); return log(`[sync] could not move to GitHub's main; your edits are back as they were (${String(e.stderr).trim().split("\n")[0]})`) }
      try { git("stash", "pop", "--quiet") } catch { return log("[sync] moved to GitHub's main, but putting your edits back hit a conflict. They are safe in `git stash list`; run `git stash pop` and resolve it") }
    }
    const after = git("rev-parse", "--short", "HEAD")
    if (before !== after || branch !== "main") log(`[sync] now on main at ${after}, level with GitHub${branch !== "main" ? ` (${branch} was already merged)` : ""}`)
  } catch (e) {
    log(`[sync] stopped: ${String(e.stderr || e.message).trim().split("\n")[0]}`)
  }
}

if (import.meta.url === `file://${process.argv[1]}`) sync()
