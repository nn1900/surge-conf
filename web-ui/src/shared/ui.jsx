import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { detectLocale, languageKey, locales, localizeDiagnostic, translate } from './messages.mjs'

const Language = createContext(null)
export const useLanguage = () => useContext(Language)
export function LanguageProvider({ children }) {
  const browser = () => detectLocale([...navigator.languages, navigator.language])
  const [detected, setDetected] = useState(browser)
  const [preference, setPreference] = useState(() => {
    try { const stored = localStorage.getItem(languageKey); return locales.includes(stored) ? stored : 'auto' } catch { return 'auto' }
  })
  const locale = preference === 'auto' ? detected : preference
  useEffect(() => { document.documentElement.lang = locale }, [locale])
  useEffect(() => {
    const update = () => setDetected(browser())
    window.addEventListener('languagechange', update)
    return () => window.removeEventListener('languagechange', update)
  }, [])
  function choose(value) {
    setPreference(value)
    try { if (value === 'auto') localStorage.removeItem(languageKey); else localStorage.setItem(languageKey, value) } catch { /* Memory-only. */ }
  }
  const t = (key, values) => translate(locale, key, values)
  const diagnostic = error => error?.values
    ? t(error.message, Object.fromEntries(Object.entries(error.values).map(([key, value]) => [key, t(value)])))
    : localizeDiagnostic(locale, typeof error === 'string' ? error : error?.message ?? '')
  return <Language.Provider value={{ preference, locale, choose, t, diagnostic }}>{children}</Language.Provider>
}

const paths = {
  server: 'M3 3h18v7H3zM3 14h18v7H3zM7 6.5h.01M7 17.5h.01',
  feed: 'M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16M4 20h.01',
  settings: 'M4 7h3m4 0h9M4 17h9m4 0h3M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0zm6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0z',
  code: 'm8 6-6 6 6 6m8-12 6 6-6 6m-3-14-2 16',
  file: 'M6 3h8l4 4v14H6zM14 3v5h4m-9 5h6m-6 4h6',
  route: 'M7 5h10a3.5 3.5 0 0 1 0 7H7a3.5 3.5 0 0 0 0 7h10M7 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zm14 14a2 2 0 1 1-4 0 2 2 0 1 1 4 0z',
  plus: 'M12 5v14M5 12h14', refresh: 'M20 10a8 8 0 1 0-2 7m2-12v5h-5',
  save: 'M4 4h13l3 3v13H4zM8 4v6h8V4M8 20v-6h8v6',
  generate: 'M4 4h8l4 4v4m-4-8v5h4M4 4v16h8m1-3h8m-4-4 4 4-4 4',
  close: 'm6 6 12 12M6 18 18 6', copy: 'M8 8h12v12H8zM16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2', check: 'm5 12 4 4L19 6',
}
export function Icon({ name }) {
  return <span data-icon={name} aria-hidden="true"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg></span>
}
export function focusProblem(error) {
  if (!error?.id) return
  const field = document.getElementById(error.id)
  for (let parent = field?.closest('details'); parent; parent = parent.parentElement.closest('details')) parent.open = true
  field?.focus()
}
export function Modal({ id, title, description, onClose, busy = false, onSubmit, error, children, actions }) {
  const dialog = useRef(null)
  const { t, diagnostic } = useLanguage()
  useEffect(() => {
    const el = dialog.current
    const trigger = document.activeElement
    el.showModal()
    return () => {
      if (el.open) el.close()
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [])
  useEffect(() => { focusProblem(error) }, [error])
  return <dialog ref={dialog} id={id} aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`} onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <form className="dialog-form" noValidate autoComplete="off" onSubmit={event => { event.preventDefault(); onSubmit() }}>
      <header className="dialog-head"><div><h2 id={`${id}-title`}>{title}</h2><p id={`${id}-description`}>{description}</p></div>
        <button type="button" className="plain icon-only" aria-label={t(id === 'generate-dialog' ? 'Close generation options' : 'Close editor')} onClick={onClose} disabled={busy}><Icon name="close" /></button>
      </header>
      <div className={`dialog-body${id === 'generate-dialog' ? ' generation-body' : ''}`}>{children}</div>
      {error && <p className="dialog-error" role="alert">{diagnostic(error)}</p>}
      <footer className="dialog-actions">{actions}</footer>
    </form>
  </dialog>
}