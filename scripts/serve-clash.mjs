#!/usr/bin/env node
// Serve the rendered Clash profile, which contains credentials. Use only on a trusted LAN.
// Standalone: HOST defaults to 0.0.0.0, PORT defaults to 8890.

import { once } from 'node:events'
import { lstatSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { isIP } from 'node:net'
import { networkInterfaces } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const clashPort = 8890
export const clashHost = '0.0.0.0'

export function isLocalAddress(address = '') {
  const ip = address.toLowerCase().replace(/^::ffff:/, '')
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number)
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127)
  }
  return isIP(ip) === 6 && (ip === '::1' || /^(?:f[cd]|fe[89ab])/i.test(ip))
}

function readProfile(configPath) {
  let outDir = '.conf'
  try {
    outDir = JSON.parse(readFileSync(configPath, 'utf8')).outDir ?? outDir
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const file = resolve(root, outDir, 'Clash.yaml')
  if (!lstatSync(file).isFile()) throw new Error('Not a regular file')
  return readFileSync(file)
}

export function createClashServer({ configPath = join(root, 'conf-gen.json') } = {}) {
  return createServer((req, res) => {
    const reply = (status, body, headers = {}) => {
      res.writeHead(status, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'X-Content-Type-Options': 'nosniff',
        ...headers,
      }).end(req.method === 'HEAD' ? undefined : body)
    }
    if (!isLocalAddress(req.socket.remoteAddress)) return reply(403, 'This profile is available only on the local network.\n')
    const path = req.url.split('?', 1)[0]
    if (path !== '/' && path !== '/Clash.yaml') return reply(404, 'Not found.\n')
    if (req.method !== 'GET' && req.method !== 'HEAD') return reply(405, 'Method not allowed.\n', { Allow: 'GET, HEAD' })
    let profile
    try {
      profile = readProfile(configPath)
    } catch {
      return reply(503, 'Clash profile unavailable. Generate Clash profiles and try again.\n')
    }
    return reply(200, profile, {
      'Content-Type': 'text/yaml; charset=utf-8',
      'Content-Disposition': 'inline; filename="Clash.yaml"',
      'Content-Length': profile.length,
    })
  })
}

export function clashUrls(host, port, { lanOnly = false, interfaces = networkInterfaces() } = {}) {
  const physical = /^(?:en|eth|wl|wi|em|ath)\d|^(?:enp|ens|eno|wlp)/
  const rank = (name, address) => {
    const wiredOrWifi = physical.test(name)
    const ipv4 = isIP(address) === 4
    const localSubnet = ipv4 && !/^(?:100\.|169\.254\.)/.test(address)
    return (localSubnet ? 4 : 0) + (wiredOrWifi ? 2 : 0) + (ipv4 ? 1 : 0)
  }
  const addresses = host === '0.0.0.0' || host === '::'
    ? Object.entries(interfaces).flatMap(([name, entries]) => entries.filter(i => !i.scopeid && (host === '::' || i.family === 'IPv4'))
      .map(i => ({ address: i.address, internal: i.internal, rank: rank(name, i.address) })))
    : [{ address: host, internal: /^(?:127\.|::1$|::ffff:127\.)/i.test(host), rank: 0 }]
  const hosts = addresses.filter(i => isLocalAddress(i.address) && (!lanOnly || !i.internal))
    .sort((a, b) => Number(a.internal) - Number(b.internal) || b.rank - a.rank).map(i => i.address)
  return [...new Set(hosts)].map(address => `http://${address.includes(':') ? `[${address}]` : address}:${port}/Clash.yaml`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const host = process.env.HOST ?? clashHost
  const port = Number(process.env.PORT ?? clashPort)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT must be an integer from 0 to 65535.')
  const server = createClashServer()
  try {
    await once(server.listen(port, host), 'listening')
    console.log('Clash profile (trusted local networks only):')
    for (const url of clashUrls(host, server.address().port)) console.log(`  ${url}`)
  } catch (error) {
    console.error(`Could not start the Clash profile server: ${error.message}`)
    process.exitCode = 1
  }
}
