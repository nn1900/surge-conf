import { Flag } from './Flag.jsx'
import { placeLine } from '../lib/place.js'

export function ExitCard({ kicker, ip, geo, error, hint, tone }) {
  return (
    <section className={tone ? `card ${tone}` : 'card'}>
      <div className="kicker">{kicker}</div>
      <div className="ip">
        <Flag geo={geo} />
        <span>{ip || '…'}</span>
      </div>
      <p className="meta">{hint || placeLine(ip, geo, error)}</p>
    </section>
  )
}
