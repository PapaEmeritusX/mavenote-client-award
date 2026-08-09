/**
 * Refuse to start the dev server on a port other than the one we asked for.
 *
 * Nuxt's dev server uses `get-port-please`, which does NOT fail when the
 * configured port is taken — it silently picks another one, and its fallback is
 * 3000, not 4101. On a machine running more than one Nuxt project that is
 * actively misleading: you ask for 4100, get 3000, and 3000 may already belong
 * to a different app you are now shadowing.
 *
 * Running as `predev` means the port is verified before Nuxt boots, so the
 * outcome is binary: the dev server is on the expected port, or it does not
 * start and says why.
 *
 * Usage: node scripts/ensure-port.mjs <port> [host]
 * The port is passed in rather than hardcoded — `nuxt.config.ts`'s
 * `devServer.port` is the source of truth, and package.json passes the same value.
 */
import net from 'node:net'
import { execSync } from 'node:child_process'

const port = Number(process.argv[2])
const host = process.argv[3] ?? '127.0.0.1'

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`ensure-port: "${process.argv[2]}" is not a valid port`)
  process.exit(1)
}

/** Best-effort: who is holding the port? Unix only, and purely informational. */
function describeHolder() {
  try {
    const out = execSync(`lsof -nP -iTCP:${port} -sTCP:LISTEN`, {
      stdio: ['ignore', 'pipe', 'ignore'],
    }).toString()
    const line = out.split('\n')[1]
    if (!line) return null
    const [command, pid] = line.split(/\s+/)
    let cwd = ''
    try {
      const info = execSync(`ps -o command= -p ${pid}`, {
        stdio: ['ignore', 'pipe', 'ignore'],
      })
        .toString()
        .trim()
      cwd = info.length > 120 ? `${info.slice(0, 120)}…` : info
    } catch {
      /* ps is best-effort too */
    }
    return { command, pid, cwd }
  } catch {
    return null
  }
}

const probe = net.createServer()

probe.once('error', (err) => {
  if (err.code !== 'EADDRINUSE') {
    console.error(`ensure-port: could not test ${host}:${port} — ${err.message}`)
    process.exit(1)
  }

  const holder = describeHolder()

  console.error(`\n  Port ${port} is already in use, so the dev server was not started.`)
  console.error(`  Nuxt would have silently fallen back to port 3000 instead.\n`)

  if (holder) {
    console.error(`  Held by  ${holder.command} (pid ${holder.pid})`)
    if (holder.cwd) console.error(`           ${holder.cwd}`)
    console.error(`\n  If that is a dev server you forgot about:  kill ${holder.pid}`)
  } else {
    console.error(`  Find it with:  lsof -nP -iTCP:${port} -sTCP:LISTEN`)
  }

  console.error('')
  process.exit(1)
})

probe.once('listening', () => {
  probe.close(() => process.exit(0))
})

probe.listen(port, host)
