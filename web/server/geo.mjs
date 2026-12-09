import { lookupGeo } from './net.mjs'

const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/

export function isLookupIp(value) {
  if (!IPV4.test(value || '')) return false
  return value.split('.').every((part) => Number(part) <= 255)
}

export async function geoFor(ip) {
  return { ip, geo: await lookupGeo(ip) }
}
