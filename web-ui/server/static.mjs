import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isPagePath } from '../src/app/routes.mjs'

const types = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' }

// Do not serve the project tree: it contains private configs and backups.
export function serveFrontend(req, send, directory) {
  if (req.method !== 'GET') return false
  const path = req.url.split('?', 1)[0]
  const page = isPagePath(path)
  const asset = /^\/assets\/([A-Za-z0-9_-]+\.(js|css))$/.exec(path)
  if (!page && !asset) return false
  try {
    const filename = page ? join(directory, 'index.html') : join(directory, 'assets', asset[1])
    send(200, page ? 'text/html; charset=utf-8' : types[asset[2]], readFileSync(filename))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    if (!page) return false
    send(503, 'text/plain; charset=utf-8', 'Web UI build missing. Run npm ci --prefix web-ui and npm run web-ui.\n')
  }
  return true
}
