import { copy } from '../copy.js'
import { browserLine } from '../lib/place.js'

export function ReachPanel({ latency, lines, udpError }) {
  return (
    <section className="card">
      <h2>{copy.reachTitle}</h2>
      <table>
        <thead>
          <tr>
            <th>{copy.columns.host}</th>
            <th>{copy.columns.tls}</th>
          </tr>
        </thead>
        <tbody>
          {(latency || []).map((row) => (
            <tr key={row.host}>
              <td>{row.host}</td>
              <td className="mono">{row.ok ? `${row.ms} ms` : row.error}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2 className="spaced">{copy.browserTitle}</h2>
      <p className="meta">{browserLine()}</p>
      {udpError ? <p className="verdict bad">{udpError}</p> : null}
      <ul>
        {lines.map((line) => (
          <li className="mono" key={line}>{line}</li>
        ))}
      </ul>
    </section>
  )
}
