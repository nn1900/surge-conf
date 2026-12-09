import { useEffect, useState } from 'react'
import { fetchGeo } from '../api/geo.js'

const empty = (ip) => ({ ip, geo: null, error: null })

export function useGeo(ip) {
  const [slot, setSlot] = useState(() => empty(ip || null))
  if (slot.ip !== (ip || null)) setSlot(empty(ip || null))
  const current = slot.ip === (ip || null) ? slot : empty(ip || null)

  useEffect(() => {
    if (!ip) return undefined
    let cancel = false
    fetchGeo(ip)
      .then((geo) => {
        if (!cancel) setSlot({ ip, geo, error: null })
      })
      .catch((err) => {
        if (!cancel) setSlot({ ip, geo: null, error: err.message })
      })
    return () => {
      cancel = true
    }
  }, [ip])

  return { geo: current.geo, error: current.error }
}
