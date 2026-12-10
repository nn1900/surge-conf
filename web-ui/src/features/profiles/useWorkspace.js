import { useCallback, useEffect, useRef, useState } from 'react'
import { normalizeHostPins } from '../../../../lib/host-pins.mjs'
import { request } from './api.mjs'
import { FormProblem, readSettings, settingsModel } from './forms.mjs'
import { validateConfig } from './schema.mjs'

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b)

export function useWorkspace(openSettings) {
  const [snapshot, setSnapshot] = useState({ config: null, revision: null })
  const [saved, setSaved] = useState(null)
  const [busy, setBusy] = useState(true)
  const lock = useRef(false)
  const [notice, setNotice] = useState(null)
  const [settings, changeSettings] = useState(null)
  const [baseline, setBaseline] = useState(null)
  const [settingsError, setSettingsError] = useState(null)
  const [clash, setClash] = useState(undefined)
  const { config, revision } = snapshot
  const settingsPending = !same(settings, baseline)
  const dirty = settingsPending || !same(config, saved)

  function resetSettings(source = config) {
    const next = source ? settingsModel(source) : null
    changeSettings(next)
    setBaseline(next)
    setSettingsError(null)
  }
  const load = useCallback(async () => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setNotice(null)
    void request('GET', '/api/clash-status').then(setClash, () => setClash(null))
    try {
      const data = await request('GET', '/api/config')
      setSnapshot(data)
      setSaved(data.config)
      resetSettings(data.config)
      if (data.revision === null) setNotice({ message: 'No configuration file exists yet. Save to create conf-gen.json.' })
    } catch (error) {
      setNotice({ message: 'Could not load configuration: {reason}', reason: error.message, error: true })
    } finally {
      lock.current = false
      setBusy(false)
    }
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const guard = event => { if (dirty) event.preventDefault() }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [dirty])

  function stage(next, message) {
    setSnapshot({ config: next, revision })
    if (!settingsPending) resetSettings(next)
    setNotice({ message })
  }

  function applySettings(announce = true) {
    if (!settingsPending) return config
    try {
      const next = readSettings(settings, config)
      setSettingsError(null)
      setBaseline(settings)
      setSnapshot({ config: next, revision })
      if (announce) setNotice({ message: 'Profile settings applied to the draft.' })
      return next
    } catch (error) {
      if (!(error instanceof FormProblem)) throw error
      openSettings()
      setSettingsError(error)
      if (!announce) setNotice({ message: error, error: true })
      return null
    }
  }

  async function save() {
    if (!config || lock.current) return
    const next = applySettings(false)
    if (!next) return
    const problem = validateConfig(next)
    if (problem) { setNotice({ message: problem, error: true }); return }
    lock.current = true
    setBusy(true)
    setNotice(null)
    try {
      const normalized = normalizeHostPins(next)
      const result = await request('PUT', '/api/config', { config: normalized, revision })
      setSnapshot({ config: normalized, revision: result.revision })
      setSaved(normalized)
      resetSettings(normalized)
      setNotice({ message: revision === null ? 'Configuration saved to conf-gen.json.' : 'Configuration saved. The previous version is in .backups/.' })
    } catch (error) {
      setNotice({ message: 'Could not save configuration: {reason}', reason: error.message, error: true })
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function generate(profiles, sync) {
    if (lock.current || revision === null || dirty) return false
    lock.current = true
    setBusy(true)
    setNotice(null)
    try {
      const result = await request('POST', '/api/generate', { profiles, sync, revision })
      setNotice({ generation: result })
      return true
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return { config, revision, busy, dirty, notice, setNotice, settings, settingsPending, settingsError, changeSettings, resetSettings: () => resetSettings(config), applySettings, stage, load, save, generate, clash }
}
