export async function fetchReport() {
  const res = await fetch('/api/report', {
    cache: 'no-store',
    headers: { 'accept-language': 'en-US,en;q=0.9' },
  })
  if (!res.ok) throw new Error(`Report failed (${res.status})`)
  return res.json()
}
