import { ANTHROPIC_NAMES, dnsVerdict, resolveName } from './dns.mjs'
import { firstIp, lookupGeo, measureTls, readText } from './net.mjs'
import { buildPaths, describePaths, googleConnection, localAnswers } from './path.mjs'

const REACH_HOSTS = ['claude.ai', 'api.anthropic.com', 'anthropic.com']

async function exitVia(url) {
  try {
    const ip = firstIp(await readText(url))
    const geo = ip ? await lookupGeo(ip) : null
    return { ip, geo, source: url }
  } catch (err) {
    return { ip: null, geo: null, source: url, error: err.message }
  }
}

export async function buildReport() {
  const [direct, proxy, dns, latency, google, locals] = await Promise.all([
    exitVia('http://myip.ipip.net'),
    exitVia('https://ifconfig.me/ip'),
    Promise.all(ANTHROPIC_NAMES.map(resolveName)),
    Promise.all(REACH_HOSTS.map((host) => measureTls(host))),
    googleConnection(),
    localAnswers(),
  ])
  const paths = buildPaths({
    direct,
    proxy,
    locals,
    google,
    anthropic: dns.find((row) => row.name === 'claude.ai'),
  })

  return {
    checkedAt: new Date().toISOString(),
    names: ANTHROPIC_NAMES,
    direct,
    proxy,
    dns,
    dnsVerdict: dnsVerdict(dns),
    paths,
    pathSummary: describePaths(paths),
    latency,
  }
}
