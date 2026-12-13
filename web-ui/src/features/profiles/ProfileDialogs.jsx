import { useState } from 'react'
import { Modal, useLanguage } from '../../shared/ui.jsx'
import { EntryFields, Flag } from './Controls.jsx'
import { entryModel, FormProblem, profileEntries, readEntry } from './forms.mjs'
import { fields, validateConfig } from './schema.mjs'

export const profileLabels = { macos: 'Surge Mac', ios: 'Surge iOS', clash: 'Clash' }

export function EntryDialog({ section, index, workspace: { config, stage }, close }) {
  const { t } = useLanguage()
  const schema = fields[section]
  const entries = profileEntries(config, section)
  const [model, change] = useState(() => section === 'json' ? null : entryModel(section, entries[index]))
  const [json, setJson] = useState(() => section === 'json' ? JSON.stringify(config, null, 2) : '')
  const [error, setError] = useState(null)
  const [confirmRemoval, setConfirmRemoval] = useState(false)
  const isJSON = section === 'json'
  function submit() {
    if (isJSON) {
      let next
      try { next = JSON.parse(json) } catch { setError(new FormProblem('Enter valid JSON before applying changes.', 'edit-json')); return }
      const problem = validateConfig(next)
      if (problem) { setError(new FormProblem(problem, 'edit-json')); return }
      stage(next, 'JSON applied to the draft.')
    } else {
      const next = [...entries]
      try {
        const item = readEntry(section, model)
        if (index == null) next.push(item)
        else next[index] = item
      } catch (error) {
        if (!(error instanceof FormProblem)) throw error
        setError(error)
        return
      }
      stage({ ...config, [section]: next }, 'Entry applied to the draft.')
    }
    close()
  }
  const actions = <>
    {!isJSON && index != null && <button id="remove" type="button" className="plain danger" onClick={() => {
      if (!confirmRemoval) return setConfirmRemoval(true)
      stage({ ...config, [section]: entries.filter((_, i) => i !== index) }, 'Entry removed from the draft.')
      close()
    }}>{t(confirmRemoval ? 'Confirm removal' : 'Remove')}</button>}
    <button type="button" onClick={close}>{t('Cancel')}</button>
    <button className="primary" type="submit">{t('Apply changes')}</button>
  </>
  return <Modal id="editor" title={t(isJSON ? 'Advanced JSON' : `${index == null ? 'Add' : 'Edit'} ${schema.single}`)}
    description={t(isJSON ? 'Edit the entire configuration, including extra fields. It may contain subscription tokens and credentials.'
      : 'Apply edits to your draft, then save the configuration to write them to disk.')} onClose={close} onSubmit={submit} {...{ error, actions }}>
    {isJSON ? <div className="field"><label htmlFor="edit-json">{t('Configuration JSON')}</label>
      <textarea id="edit-json" className="raw-json" value={json} spellCheck={false} aria-invalid={!!error || undefined} onChange={event => setJson(event.target.value)} />
    </div> : <>
      <EntryFields definitions={[...schema.basic, ...(schema.routing ?? [])]} prefix="edit" {...{ section, model, change, error }} />
      {!!schema.advanced?.length && <details><summary>{t('Advanced options')}</summary><div className="advanced-fields">
        <EntryFields definitions={schema.advanced} prefix="edit" {...{ section, model, change, error }} />
        {schema.surgeOverrides && <fieldset className="option-group"><legend>{t('Surge overrides')}</legend><div className="settings-fields">
          <EntryFields definitions={schema.surgeOverrides} prefix="edit" {...{ section, model, change, error }} />
        </div></fieldset>}
      </div></details>}
    </>}
  </Modal>
}

export function GenerateDialog({ workspace: { busy, revision, dirty, generate }, close }) {
  const { t } = useLanguage()
  const [profiles, setProfiles] = useState(Object.keys(profileLabels))
  const [sync, setSync] = useState(false)
  const [error, setError] = useState(null)
  const hasSurge = profiles.some(profile => profile !== 'clash')
  const needsSave = revision === null || dirty
  const message = busy ? 'Generating the selected profiles…' : needsSave ? 'Save your configuration before generating profiles.' : !profiles.length ? 'Select at least one profile to generate.' : ''
  async function submit() {
    if (busy || needsSave || !profiles.length) return
    setError(null)
    try {
      if (await generate(profiles, sync)) close()
    } catch (error) { setError(error) }
  }
  function toggle(profile, selected) {
    const next = selected ? [...profiles, profile] : profiles.filter(value => value !== profile)
    setProfiles(Object.keys(profileLabels).filter(value => next.includes(value)))
    if (!next.some(value => value !== 'clash')) setSync(false)
    setError(null)
  }
  return <Modal id="generate-dialog" title={t('Generate profiles')} description={t('Build profiles from the configuration saved on disk.')}
    onClose={close} onSubmit={submit} {...{ busy, error }} actions={<>
      <button type="button" disabled={busy} onClick={close}>{t('Cancel')}</button>
      <button type="submit" className="primary" disabled={busy || needsSave || !profiles.length}>{t(busy ? 'Generating…' : 'Generate')}</button>
    </>}>
    <fieldset className="option-group" disabled={busy}><legend>{t('Profiles to generate')}</legend>
      {Object.entries(profileLabels).map(([profile, label]) => <Flag key={profile} label={label} selected={profiles.includes(profile)} change={selected => toggle(profile, selected)} />)}
    </fieldset>
    <div><Flag label="Sync to iCloud" selected={sync} disabled={busy || !hasSurge} change={value => { setSync(value); setError(null) }} />
      <p>{t(hasSurge ? 'Publish the selected Surge profiles to Surge’s iCloud Drive folder. Clash stays local.' : 'Select a Surge profile to enable iCloud sync. Clash stays local.')}</p></div>
    {message && <p id="generate-status" role="status">{t(message)}</p>}
  </Modal>
}
