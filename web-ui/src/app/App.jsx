import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
import { ClashStatus } from '../features/clash/ClashStatus.jsx'
import { EntryDialog, GenerateDialog, profileLabels } from '../features/profiles/ProfileDialogs.jsx'
import { ProfileOverview } from '../features/profiles/ProfileOverview.jsx'
import { ProfileSettings } from '../features/profiles/ProfileSettings.jsx'
import { useWorkspace } from '../features/profiles/useWorkspace.js'
import { Icon, useLanguage } from '../shared/ui.jsx'
import { routes } from './routes.mjs'

export function App() {
  const { t, diagnostic, locale } = useLanguage()
  const navigate = useNavigate()
  const location = useLocation()
  const lastPath = useRef(location.pathname)
  const onSettingsPage = location.pathname.replace(/\/$/, '') === routes.settings
  const openSettings = () => { if (!onSettingsPage) navigate(routes.settings) }
  const workspace = useWorkspace(openSettings)
  const { config, busy, dirty, revision, notice, setNotice } = workspace
  const [dialog, setDialog] = useState(null)
  const close = () => setDialog(null)
  const heading = onSettingsPage ? 'settings-title' : 'overview-title'
  const legacySettings = location.pathname === routes.overview && ['#settings', '#settings-title'].includes(location.hash)

  useEffect(() => {
    if (legacySettings) return
    const id = location.hash.slice(1)
    if (id) document.getElementById(id)?.scrollIntoView()
    else if (!workspace.settingsError?.id || !onSettingsPage) {
      window.scrollTo(0, 0)
      if (lastPath.current !== location.pathname) document.getElementById(heading)?.focus({ preventScroll: true })
    }
    lastPath.current = location.pathname
    document.title = `${t(onSettingsPage ? 'Profile settings' : 'Profile configuration')} · Surge Config`
  }, [location.pathname, location.hash, legacySettings, onSettingsPage, locale])

  function edit(section, index) {
    if (!config || busy) return
    if (section === 'json' && workspace.settingsPending) {
      openSettings()
      return setNotice({ message: 'Apply or reset your settings edits before editing the full JSON.', error: true })
    }
    if (section !== 'json' && Object.hasOwn(config, section) && !Array.isArray(config[section])) {
      return setNotice({ message: 'Correct this section in Advanced JSON before adding an entry.', error: true })
    }
    setDialog({ kind: 'edit', section, index })
  }
  const state = busy ? (config ? 'Working…' : 'Loading…') : !config ? 'Unavailable' : dirty ? 'Unsaved changes' : revision === null ? 'New file' : 'Saved on disk'
  const fileState = <span id="file-state" className="file-state" data-dirty={dirty}>{t(state)}</span>
  let feedback = notice?.reason ? t(notice.message, { reason: diagnostic(notice.reason) }) : diagnostic(notice?.message)
  if (notice?.generation) {
    const { profiles, synced } = notice.generation
    feedback = t(synced ? 'Generated {profiles}. Selected Surge profiles synced to iCloud.' : 'Generated {profiles}.', {
      profiles: new Intl.ListFormat(locale).format(profiles.map(profile => profileLabels[profile])),
    })
  }
  return <>
    <a className="skip" href={`#${heading}`} onClick={event => { event.preventDefault(); document.getElementById(heading)?.focus() }}>{t('Skip to configuration')}</a>
    <div className="shell">
      <Sidebar busy={busy} ready={!!config} edit={edit} />
      <main id="main" tabIndex={-1}>
        <header className="workbar"><div className="workbar-inner">
          <ClashStatus status={workspace.clash} onError={message => setNotice({ message, error: true })} />
          <div className="actions">
            <button id="reload" type="button" disabled={busy} onClick={() => { if (!dirty || window.confirm(t('Discard unsaved changes and reload the file?'))) void workspace.load() }}><Icon name="refresh" />{t('Reload')}</button>
            <button id="open-generate" type="button" disabled={busy || !config} onClick={() => setDialog({ kind: 'generate' })}><Icon name="generate" />{t('Generate profiles')}</button>
            <button id="save" type="button" className="primary" disabled={busy || !config || (!dirty && revision !== null)} onClick={workspace.save}><Icon name="save" />{t('Save configuration')}</button>
          </div>
        </div><div id="notice" className="notice" role="status" hidden={!feedback} data-error={notice?.error === true}>{feedback}</div></header>
        <Routes>
          <Route path={routes.overview} element={legacySettings ? <Navigate to={routes.settings} replace /> : <ProfileOverview {...{ fileState, workspace, edit }} />} />
          <Route path={routes.settings} element={<ProfileSettings {...{ fileState, workspace }} />} />
          <Route path="*" element={<Navigate to={routes.overview} replace />} />
        </Routes>
      </main>
    </div>
    {dialog?.kind === 'edit' && <EntryDialog {...dialog} workspace={workspace} close={close} />}
    {dialog?.kind === 'generate' && <GenerateDialog workspace={workspace} close={close} />}
  </>
}

function Sidebar({ busy, ready, edit }) {
  const { t, preference, choose } = useLanguage()
  return <aside className="sidebar" aria-label={t('Configuration navigation')}>
    <Link to={routes.overview} className="brand brand-link"><svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="currentColor" /><path d="M6 19h5l3-8 4 12 3-7h5" fill="none" stroke="#192b40" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      <div>Surge Config <small>{t('Profile workspace')}</small></div>
    </Link>
    <nav aria-label={t('Sections')}>
      <Link to={`${routes.overview}#vps`} className="nav-item"><Icon name="server" />{t('VPS nodes')}</Link>
      <Link to={`${routes.overview}#subscriptions`} className="nav-item"><Icon name="feed" />{t('Subscriptions')}</Link>
      <NavLink to={routes.settings} className="nav-item"><Icon name="settings" />{t('Profile settings')}</NavLink>
      <button className="nav-item" type="button" disabled={busy || !ready} onClick={() => edit('json')}><Icon name="code" />{t('Advanced JSON')}</button>
    </nav>
    <div className="sidebar-footer"><label className="language-field"><span>{t('Language')}</span>
      <select id="language" value={preference} onChange={event => choose(event.target.value)}>
        <option value="auto">{t('Browser default')}</option><option value="en" lang="en">English</option>
        <option value="zh-Hans" lang="zh-Hans">简体中文</option><option value="zh-Hant" lang="zh-Hant">繁體中文</option>
      </select></label>
      <div className="local-note"><span className="dot" aria-hidden="true" />{t('Local editor')}<small>{t('Reads and writes on this machine.')}</small></div>
    </div>
  </aside>
}
