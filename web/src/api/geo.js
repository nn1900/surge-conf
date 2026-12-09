export async function fetchGeo(ip) {
  const res = await fetch(`/api/geo?ip=${encodeURIComponent(ip)}`, {
    cache: 'no-store',
    headers: { 'accept-language': 'en-US,en;q=0.9' },
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error || `Lookup failed (${res.status})`)
  return body.geo
}
