import { copy } from '../copy.js'

function Meaning({ kinds }) {
  const kind = kinds?.[0] || 'none'
  const label = copy.kinds[kind] || copy.kinds.none
  const tone = kind === 'fake-ip' ? 'ok' : kind === 'public' ? 'bad' : 'warn'
  return <span className={`pill ${tone}`}>{label}</span>
}

export function DnsPanel({ verdict, rows, error }) {
  return (
    <section className="card">
      <h2>{copy.dnsTitle}</h2>
      <p className={verdict?.leak ? 'verdict bad' : 'verdict ok'}>
        {error || verdict?.summary || copy.dnsLoading}
      </p>
      <table>
        <thead>
          <tr>
            <th>{copy.columns.name}</th>
            <th>{copy.columns.answer}</th>
            <th>{copy.columns.meaning}</th>
          </tr>
        </thead>
        <tbody>
          {(rows || []).map((row) => (
            <tr key={row.name}>
              <td>{row.name}</td>
              <td className="mono">{row.error || row.answers.join(', ') || '—'}</td>
              <td>
                <Meaning kinds={row.kinds} /> {row.ms} ms
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
