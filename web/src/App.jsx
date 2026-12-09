import { useState } from 'react'
import { copy } from './copy.js'
import { useGeo } from './hooks/useGeo.js'
import { useIce } from './hooks/useIce.js'
import { useReport } from './hooks/useReport.js'
import { DnsPanel } from './components/DnsPanel.jsx'
import { PathPanel } from './components/PathPanel.jsx'
import { ExitCard } from './components/ExitCard.jsx'
import { ReachPanel } from './components/ReachPanel.jsx'

export default function App() {
  const { report, error, pending, reload } = useReport()
  const [run, setRun] = useState(0)
  const ice = useIce(run)
  const udp = useGeo(ice.srflx)

  function again() {
    setRun((value) => value + 1)
    reload()
  }

  const directIp = report?.direct?.ip
  const leakedUdp = Boolean(ice.srflx && directIp && ice.srflx === directIp)

  return (
    <main>
      <header>
        <div>
          <h1>{copy.title}</h1>
          <p className="lead">{copy.lead}</p>
        </div>
        <button type="button" onClick={again} disabled={pending}>
          {pending ? copy.running : copy.again}
        </button>
      </header>

      <div className="grid3">
        <ExitCard
          kicker={copy.exits.direct}
          ip={report?.direct?.ip}
          geo={report?.direct?.geo}
          error={report?.direct?.error}
        />
        <ExitCard
          kicker={copy.exits.proxy}
          ip={report?.proxy?.ip}
          geo={report?.proxy?.geo}
          error={report?.proxy?.error}
        />
        <ExitCard
          kicker={copy.exits.udp}
          ip={ice.error ? copy.failed : ice.srflx}
          geo={udp.geo}
          hint={leakedUdp ? copy.udpLeak : ice.srflx ? copy.udpHint : copy.udpWait}
          tone={leakedUdp ? 'bad' : ''}
        />
      </div>

      <div className="grid2">
        <DnsPanel verdict={report?.dnsVerdict} rows={report?.dns} error={error} />
        <ReachPanel latency={report?.latency} lines={ice.lines} udpError={ice.error} />
      </div>
      <PathPanel
        paths={report?.paths}
        summary={report?.pathSummary}
        udp={{ ip: ice.srflx, geo: udp.geo }}
      />
      <footer>{copy.footer}</footer>
    </main>
  )
}
