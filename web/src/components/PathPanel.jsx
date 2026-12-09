import { copy } from '../copy.js'
import { placeLine } from '../lib/place.js'
import { Flag } from './Flag.jsx'

function Meaning({ kinds }) {
  const kind = kinds?.[0] || 'none'
  const label = copy.kinds[kind] || copy.kinds.none
  const tone = kind === 'fake-ip' ? 'ok' : kind === 'public' ? 'bad' : 'warn'
  return <span className={`pill ${tone}`}>{label}</span>
}

function Endpoint({ ip, subnet, geo }) {
  if (!ip && !subnet) return '—'
  return (
    <span>
      <span className="ip-line">
        <Flag geo={geo} />
        <span className="mono">{ip || subnet}</span>
      </span>
      {ip && subnet ? <div className="subtle mono">{subnet}</div> : null}
      <div className="subtle">{placeLine(ip || subnet.split('/')[0], geo)}</div>
    </span>
  )
}

export function PathPanel({ paths, summary, udp }) {
  const rows = (paths || []).map((row) => {
    if (row.id !== 'anthropic' || !udp?.ip) return row
    return { ...row, egress: { ip: udp.ip, subnet: '', geo: udp.geo } }
  })

  return (
    <section className="card stack">
      <h2>{copy.pathTitle}</h2>
      <p className="verdict">{summary || copy.pathLoading}</p>
      <table>
        <thead>
          <tr>
            <th>{copy.columns.path}</th>
            <th>{copy.columns.name}</th>
            <th>{copy.columns.answer}</th>
            <th>{copy.columns.egress}</th>
            <th>{copy.columns.resolver}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{row.label}</td>
              <td>
                <div className="mono">{row.name}</div>
                {row.via ? <div className="subtle">via {row.via}</div> : null}
              </td>
              <td>
                <span className="mono">{row.local?.answers?.[0] || '—'}</span>
                {' '}
                <Meaning kinds={row.local?.kinds} />
              </td>
              <td>
                {row.id === 'anthropic' && !row.egress?.ip
                  ? copy.udpWait
                  : <Endpoint ip={row.egress?.ip} subnet={row.egress?.subnet} geo={row.egress?.geo} />}
              </td>
              <td>
                {row.resolver?.ip
                  ? <Endpoint ip={row.resolver.ip} geo={row.resolver.geo} />
                  : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
