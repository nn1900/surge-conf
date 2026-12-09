import { resolveName } from './dns.mjs'
import { lookupGeo, readText } from './net.mjs'

const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/

function ipToInt(ip) {
  return ip.split('.').reduce((acc, part) => ((acc << 8) + Number(part)) >>> 0, 0)
}

export function inCidr(ip, cidr) {
  const [base, bitsRaw] = String(cidr || '').split('/')
  const bits = Number(bitsRaw)
  if (!IPV4.test(ip) || !IPV4.test(base) || !Number.isInteger(bits) || bits < 0 || bits > 32) return false
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
  return (ipToInt(ip) & mask) === (ipToInt(base) & mask)
}

export async function googleConnection() {
  const body = await readText(
    'https://dns.google/resolve?name=o-o.myaddr.l.google.com&type=TXT',
    9000,
    { accept: 'application/dns-json' },
  )
  const data = JSON.parse(body)
  const texts = (data.Answer || [])
    .filter((row) => row.type === 16)
    .map((row) => String(row.data).replace(/^"|"$/g, ''))
  const resolver = texts.find((text) => IPV4.test(text)) || ''
  const subnet = texts.find((text) => text.startsWith('edns0-client-subnet '))
    ?.slice('edns0-client-subnet '.length) || ''
  const [resolverGeo, subnetGeo] = await Promise.all([
    resolver ? lookupGeo(resolver) : null,
    subnet ? lookupGeo(subnet.split('/')[0]) : null,
  ])
  return { resolver, resolverGeo, subnet, subnetGeo }
}

export async function localAnswers() {
  const [direct, proxy, google, myaddr] = await Promise.all([
    resolveName('myip.ipip.net'),
    resolveName('ifconfig.me'),
    resolveName('dns.google'),
    resolveName('o-o.myaddr.l.google.com'),
  ])
  return { direct, proxy, google, myaddr }
}

export function buildPaths({ direct, proxy, locals, google, anthropic }) {
  const sameProxy = Boolean(google.subnet && proxy.ip && inCidr(proxy.ip, google.subnet))
  return [
    {
      id: 'direct',
      label: 'Direct',
      name: 'myip.ipip.net',
      local: locals.direct,
      egress: { ip: direct.ip, subnet: '', geo: direct.geo },
      resolver: null,
    },
    {
      id: 'proxy',
      label: 'Default proxy',
      name: 'ifconfig.me',
      local: locals.proxy,
      egress: { ip: proxy.ip, subnet: '', geo: proxy.geo },
      resolver: null,
    },
    {
      id: 'google',
      label: 'Google',
      name: 'o-o.myaddr.l.google.com',
      via: 'dns.google',
      local: locals.myaddr,
      egress: {
        ip: sameProxy ? proxy.ip : '',
        subnet: google.subnet,
        geo: sameProxy ? proxy.geo : google.subnetGeo,
      },
      resolver: google.resolver
        ? { ip: google.resolver, geo: google.resolverGeo }
        : null,
    },
    {
      id: 'anthropic',
      label: 'Anthropic',
      name: 'claude.ai',
      local: anthropic,
      egress: null,
      resolver: null,
    },
  ]
}

export function describePaths(paths) {
  const google = paths.find((row) => row.id === 'google')
  const from = google?.egress?.ip || google?.egress?.subnet
  const resolver = google?.resolver
  if (!from || !resolver?.ip) return 'The Google connection did not report an egress.'
  const where = [resolver.geo?.city, resolver.geo?.country].filter(Boolean).join(', ')
  const whereText = where ? ` in ${where}` : ''
  return `Each row is a connection Surge routed. ${google.name}, requested through ${google.via}, left from ${from}. ${resolver.ip}${whereText} resolved the name on that path.`
}
