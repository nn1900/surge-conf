import { geoFor, isLookupIp } from './geo.mjs'
import { buildReport } from './report.mjs'

function sendJson(res, status, body) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(body))
}

async function handle(req, res, next) {
  const url = new URL(req.url || '/', 'http://127.0.0.1')
  try {
    if (url.pathname === '/api/report') {
      sendJson(res, 200, await buildReport())
      return
    }
    if (url.pathname === '/api/geo') {
      const ip = url.searchParams.get('ip') || ''
      if (!isLookupIp(ip)) {
        sendJson(res, 400, { error: 'Invalid address' })
        return
      }
      sendJson(res, 200, await geoFor(ip))
      return
    }
  } catch (err) {
    res.statusCode = 500
    res.setHeader('content-type', 'text/plain; charset=utf-8')
    res.end(err.message)
    return
  }
  next()
}

export function reportApi() {
  return {
    name: 'claude-path-api',
    configureServer(server) {
      server.middlewares.use(handle)
    },
    configurePreviewServer(server) {
      server.middlewares.use(handle)
    },
  }
}
