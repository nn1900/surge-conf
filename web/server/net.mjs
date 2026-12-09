import { connect } from 'node:tls'

const GEO_TIMEOUT_MS = 8000
const FETCH_TIMEOUT_MS = 9000

export async function readText(url, ms = FETCH_TIMEOUT_MS, headers = {}) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), ms)
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'user-agent': 'surge-conf-check',
        'accept-language': 'en-US,en;q=0.9',
        ...headers,
      },
    })
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
    return await res.text()
  } finally {
    clearTimeout(timer)
  }
}

export function firstIp(body) {
  const match = String(body).match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/)
  return match ? match[0] : null
}

export async function lookupGeo(ip) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), GEO_TIMEOUT_MS)
  try {
    const res = await fetch(`https://ipwho.is/${ip}?lang=en`, {
      signal: ctrl.signal,
      headers: { 'accept-language': 'en-US,en;q=0.9' },
    })
    const data = await res.json()
    if (!data || data.success === false) return null
    return {
      country: data.country || '',
      countryCode: data.country_code || '',
      region: data.region || '',
      city: data.city || '',
      org: data.connection?.org || data.connection?.isp || '',
      asn: data.connection?.asn ? `AS${data.connection.asn}` : '',
      isp: data.connection?.isp || '',
    }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export function measureTls(host, port = 443, ms = 12000) {
  return new Promise((resolve) => {
    const started = Date.now()
    const socket = connect({ host, port, servername: host })
    const finish = (ok, error) => {
      socket.destroy()
      resolve({ host, port, ok, ms: Date.now() - started, error })
    }
    socket.setTimeout(ms)
    socket.once('secureConnect', () => finish(true))
    socket.once('timeout', () => finish(false, 'timeout'))
    socket.once('error', (err) => finish(false, err.code || err.message))
  })
}
