import { useCallback, useEffect, useState } from 'react'
import { fetchReport } from '../api/report.js'

export function useReport() {
  const [report, setReport] = useState(null)
  const [error, setError] = useState(null)
  const [pending, setPending] = useState(true)

  const reload = useCallback(async () => {
    setPending(true)
    setError(null)
    try {
      setReport(await fetchReport())
    } catch (err) {
      setError(err.message)
    } finally {
      setPending(false)
    }
  }, [])

  useEffect(() => {
    let cancel = false
    fetchReport()
      .then((data) => {
        if (!cancel) setReport(data)
      })
      .catch((err) => {
        if (!cancel) setError(err.message)
      })
      .finally(() => {
        if (!cancel) setPending(false)
      })
    return () => {
      cancel = true
    }
  }, [])

  return { report, error, pending, reload }
}
