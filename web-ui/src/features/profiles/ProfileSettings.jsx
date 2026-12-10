import { useEffect, useState } from 'react'
import { readHostPins } from '../../../../lib/host-pins.mjs'
import { focusProblem, useLanguage } from '../../shared/ui.jsx'
import { EntryFields, Flag, Options, TextField } from './Controls.jsx'
import { homeFields, homeNodeModel, profileEntries, rowId, tailscaleFields } from './forms.mjs'
import { fields } from './schema.mjs'

export function ProfileSettings({ workspace: w, fileState }) {
  const { t, diagnostic } = useLanguage()
  const { settings: model, settingsError: error, changeSettings: change } = w
  useEffect(() => { focusProblem(error) }, [error])
  const general = fields.settings.basic.filter(field => field[2] !== 'object')
  const pinError = model && (model.hostText === model.pins.text ? model.pins.error : readHostPins({ HOST_PINS: model.hostText }).error)
  return <section className="content" aria-labelledby="settings-title">
    <header className="intro">
      <div className="intro-heading"><h1 id="settings-title" tabIndex={-1}>{t('Profile settings')}</h1>{fileState}</div>
      <p>{t('Set profile defaults, shared host pins, template variables, and your home exit.')}</p>
    </header>
    {!model ? <p>{t(w.busy ? 'Loading…' : 'Configuration could not be loaded.')}</p> :
      <form className="profile-form" noValidate autoComplete="off" inert={w.busy} onSubmit={event => { event.preventDefault(); w.applySettings() }}>
        <div className="settings-panel"><fieldset className="option-group"><legend>{t('General')}</legend>
          <div className="settings-grid">{general.map(field => <TextField key={field[0]} field={field} prefix="settings" error={error}
            value={model.general[field[0]]} change={value => change({ ...model, general: { ...model.general, [field[0]]: value } })} />)}</div>
        </fieldset></div>
        <section className="settings-panel" aria-labelledby="host-pins-label"><div className="field">
          <label id="host-pins-label" className="settings-panel-title" htmlFor="settings-host-pins">{t('Host pins')}</label>
          <p id="host-pins-hint">{t('Use one hostname = address line per pin. The same list is used by Surge iOS and Clash.')}</p>
          <textarea id="settings-host-pins" rows={6} value={model.hostText} spellCheck={false} autoCapitalize="off"
            aria-describedby={`host-pins-hint${pinError ? ' host-pins-error' : ''}`} aria-invalid={!!pinError || error?.id === 'settings-host-pins' || undefined}
            placeholder="local.example.net = 192.0.2.1" onChange={event => change({ ...model, hostText: event.target.value })} />
          {pinError && <p id="host-pins-error" className="settings-error" role="alert">{diagnostic(pinError)}</p>}
        </div></section>
        <div className="settings-panel"><Options title="Template variables" hint="Credential values are masked." addLabel="+ Add variable" multiline
          rows={model.vars} change={vars => change({ ...model, vars })} suggestions={{ SURGE_API_KEY: 'text', CLASH_SECRET: 'text' }} error={error} /></div>
        <div className="settings-panel"><fieldset className="option-group"><legend>{t('Home exit')}</legend>
          <Flag label="Configure a home exit" selected={model.homeEnabled} change={homeEnabled => change({ ...model, homeEnabled })} />
          {model.homeEnabled && <HomeExit model={model.home} change={home => change({ ...model, home })} config={w.config} error={error} />}
        </fieldset></div>
        {error && <p className="settings-error" role="alert">{diagnostic(error)}</p>}
        <footer className="settings-actions">
          <p>{t('Apply settings to your draft, or save the configuration to write your changes to disk.')}</p>
          <div className="actions"><button type="button" disabled={!w.settingsPending} onClick={w.resetSettings}>{t('Reset form')}</button>
            <button type="submit" className="primary" disabled={!w.settingsPending}>{t('Apply changes')}</button></div>
        </footer>
      </form>}
  </section>
}

function HomeExit({ model, change, config, error }) {
  const { t } = useLanguage()
  const choices = [...new Set(['DIRECT', ...profileEntries(config, 'vps').map(entry => entry?.name).filter(Boolean)])]
  const update = (key, value) => change({ ...model, [key]: value })
  const updateTail = (key, value) => update('tail', { ...model.tail, [key]: value })
  return <div className="settings-fields">
    {homeFields.map(field => <TextField key={field[0]} field={field} prefix="home" value={model[field[0]]} change={value => update(field[0], value)} error={error} />)}
    <fieldset className="option-group"><legend>{t('Hops')}</legend>
      <small>{t('Choose VPS nodes as hops, or DIRECT if the client can already reach the home exit.')}</small>
      <div className="option-rows">{model.hops.map(hop => <div className="option-row option-choice" key={hop.id}>
        <select id={`hop-${hop.id}`} aria-label={t('Hops')} value={hop.value} aria-invalid={error?.id === `hop-${hop.id}` || undefined}
          onChange={event => update('hops', model.hops.map(item => item.id === hop.id ? { ...item, value: event.target.value } : item))}>
          <option value="">{t('Choose a hop')}</option>
          {[...new Set([...choices, ...(hop.value ? [hop.value] : [])])].map(value => <option key={value} value={value}>{value}</option>)}
        </select><button type="button" className="plain danger option-remove" onClick={() => update('hops', model.hops.filter(item => item.id !== hop.id))}>{t('Remove')}</button>
      </div>)}</div>
      <button id="add-hop" type="button" className="option-add" onClick={() => update('hops', [...model.hops, { id: rowId(), value: '' }])}>{t('+ Add hop')}</button>
    </fieldset>
    <fieldset className="option-group"><legend>{t('Home nodes')}</legend>
      <div className="settings-fields">{model.nodes.map(entry => <HomeNode key={entry.id} model={entry} error={error}
        change={next => update('nodes', model.nodes.map(item => item.id === entry.id ? next : item))}
        remove={() => update('nodes', model.nodes.filter(item => item.id !== entry.id))} />)}</div>
      <button id="add-home-node" type="button" className="option-add" onClick={() => update('nodes', [...model.nodes, { ...homeNodeModel(), fresh: true }])}>{t('+ Add home node')}</button>
    </fieldset>
    <fieldset className="option-group"><legend>Tailscale</legend>
      <Flag label="Configure a Tailscale policy" selected={model.tail.enabled} change={value => updateTail('enabled', value)} />
      {model.tail.enabled && <div className="settings-fields">
        {tailscaleFields.map(field => <TextField key={field[0]} field={field} prefix="tail" value={model.tail[field[0]]} change={value => updateTail(field[0], value)} error={error} />)}
        <Options title="Tailscale options" addLabel="+ Add option" rows={model.tail.options} change={value => updateTail('options', value)} error={error}
          hint="For a per-platform setting, use an Object with ios, macos, or clash entries. Use a List for multiple DNS servers."
          suggestions={{ exitNode: 'text', autoAddMagicDnsRule: 'boolean', authKey: 'text', dnsServer: 'list' }} />
      </div>}
    </fieldset>
  </div>
}

function HomeNode({ model, error, change, remove }) {
  const { t } = useLanguage()
  const prefix = `home-node-${model.id}`
  const [open, setOpen] = useState(!!model.fresh)
  function toggle(engine, selected) {
    change({ ...model, engines: selected ? [...model.engines, engine] : model.engines.filter(value => value !== engine) })
  }
  return <details open={open} onToggle={event => setOpen(event.currentTarget.open)}><summary>{model.input.name || t('New home node')}</summary><div className="settings-fields">
    <EntryFields definitions={fields.vps.basic} {...{ model, error, change, prefix }} section="vps" />
    <fieldset className="option-group"><legend>{t('Include in')}</legend>
      <Flag id={`engines-${model.id}`} label="Surge" selected={model.engines.includes('surge')} change={selected => toggle('surge', selected)} />
      <Flag label="Clash" selected={model.engines.includes('clash')} change={selected => toggle('clash', selected)} />
    </fieldset>
    <EntryFields definitions={fields.vps.advanced} {...{ model, error, change, prefix }} section="vps" />
    <button type="button" className="plain danger option-add" onClick={remove}>{t('Remove home node')}</button>
  </div></details>
}
