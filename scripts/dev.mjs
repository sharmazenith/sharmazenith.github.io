/* npm run dev: sync with GitHub, start the dev server, and keep checking GitHub every 45 seconds while it runs. */
import { spawn } from "node:child_process"
import { sync } from "./sync.mjs"

sync()
const timer = setInterval(sync, 45_000)
const dev = spawn("npx", ["astro", "dev", ...process.argv.slice(2)], { stdio: "inherit" })
const stop = () => { clearInterval(timer); dev.kill("SIGINT") }
process.on("SIGINT", stop); process.on("SIGTERM", stop)
dev.on("exit", (code) => { clearInterval(timer); process.exit(code ?? 0) })
