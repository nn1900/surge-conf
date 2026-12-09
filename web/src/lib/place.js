const locale = 'en-US'

export function placeLine(ip, geo, error) {
  if (error) return error
  if (!ip) return ''
  if (!geo) return ''
  return [geo.city, geo.region, geo.country, geo.asn, geo.org].filter(Boolean).join(' · ')
}

export function browserLine() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const zoneName = new Intl.DateTimeFormat(locale, { timeZoneName: 'long' })
    .formatToParts(new Date())
    .find((part) => part.type === 'timeZoneName')?.value
  return [zone, zoneName, navigator.language, navigator.platform].filter(Boolean).join(' · ')
}

export function srflxAddress(candidate) {
  const match = / (\d+\.\d+\.\d+\.\d+) \d+ typ srflx/.exec(candidate)
  return match ? match[1] : null
}
