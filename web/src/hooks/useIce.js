import { useEffect, useState } from 'react'
import { srflxAddress } from '../lib/place.js'

const STUN = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
]

const empty = (generation) => ({ generation, lines: [], srflx: null, error: null })

export function useIce(generation) {
  const [snapshot, setSnapshot] = useState(() => empty(generation))
  if (snapshot.generation !== generation) setSnapshot(empty(generation))
  const current = snapshot.generation === generation ? snapshot : empty(generation)

  useEffect(() => {
    const pc = new RTCPeerConnection({ iceServers: STUN })
    const seen = new Set()
    pc.createDataChannel('probe')
    pc.onicecandidate = (event) => {
      const line = event.candidate?.candidate
      if (!line || seen.has(line)) return
      seen.add(line)
      const address = srflxAddress(line)
      setSnapshot((prev) => {
        if (prev.generation !== generation) return prev
        return {
          ...prev,
          lines: [...prev.lines, line],
          srflx: address || prev.srflx,
        }
      })
    }
    pc.createOffer()
      .then((offer) => pc.setLocalDescription(offer))
      .catch((err) => {
        setSnapshot((prev) => (
          prev.generation === generation ? { ...prev, error: err.message } : prev
        ))
      })
    return () => pc.close()
  }, [generation])

  return { lines: current.lines, srflx: current.srflx, error: current.error }
}
