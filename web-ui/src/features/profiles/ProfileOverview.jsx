import { Icon, useLanguage } from '../../shared/ui.jsx'
import { profileEntries, vpsConnections } from './forms.mjs'

const inventory = {
  vps: {
    label: 'VPS nodes', description: 'Configured proxy connections for Surge and Clash.', add: 'Add VPS node',
    loading: 'Loading VPS nodes…', empty: 'No VPS nodes yet. Add a server to include it in your profiles.', unnamed: 'Unnamed VPS node',
    columns: ['Name', 'Surge', 'Clash', 'Edit'],
  },
  subscriptions: {
    label: 'Subscriptions', description: 'Provider feeds for Surge and Clash. Feed URLs are hidden in this list.', add: 'Add subscription',
    loading: 'Loading subscriptions…', empty: 'No subscriptions yet. Add a provider to include its feeds.', unnamed: 'Unnamed subscription',
    columns: ['Provider', 'Feeds', 'Edit'],
  },
}

export function ProfileOverview({ fileState, workspace, edit }) {
  const { t } = useLanguage()
  return <div className="content" id="overview-view">
    <header className="intro"><div className="intro-heading"><h1 id="overview-title" tabIndex={-1}>{t('Profile configuration')}</h1>{fileState}</div>
      <p>{t('Manage the VPS nodes and subscription feeds used to generate your Surge and Clash profiles.')}</p>
    </header>
    <div className="route" aria-label={t('Configuration flow')}>
      <RouteStop icon="feed" name={t('Subscriptions')} help={t('Optional relay hops')} />
      <span className="route-link" aria-hidden="true" />
      <RouteStop icon="route" name={workspace.config?.relayGroup ?? 'Relay'} help={t('Direct, subscription, or relay VPS')} />
      <span className="route-link" aria-hidden="true" />
      <RouteStop icon="server" name={t('VPS nodes')} help={t('Configured exits')} />
    </div>
    {Object.keys(inventory).map(section => <Inventory key={section} {...{ section, workspace, edit }} />)}
    <footer className="next-step"><Icon name="file" /><p>{t('Before replacing an existing configuration, the editor saves a copy in .backups/.')}</p></footer>
  </div>
}
function RouteStop({ icon, name, help }) {
  return <div className="route-stop"><Icon name={icon} /><div><strong>{name}</strong><small>{help}</small></div></div>
}
function ConnectionCell({ connection }) {
  const { t } = useLanguage()
  if (!connection.enabled) return <td><small>{t('Not included')}</small></td>
  return <td className="connection-cell"><span>{connection.protocol || t('Not set')}</span>
    {connection.address && <small>{connection.address}</small>}</td>
}
function Inventory({ section, workspace: { config, busy }, edit }) {
  const { locale, t } = useLanguage()
  const copy = inventory[section]
  const vps = section === 'vps'
  const entries = profileEntries(config, section)
  return <section id={section} className="inventory" aria-labelledby={`${section}-title`}>
    <header className="section-head"><div><h2 id={`${section}-title`}>{t(copy.label)}{' '}
      {config && <span className="count">{new Intl.NumberFormat(locale).format(entries.length)}</span>}</h2><p>{t(copy.description)}</p></div>
      <button type="button" disabled={busy || !config} onClick={() => edit(section)}><Icon name="plus" />{t(copy.add)}</button>
    </header>
    <div className="table-wrap">
      {!config ? <p>{t(busy ? copy.loading : 'Configuration could not be loaded.')}</p>
        : Object.hasOwn(config, section) && !Array.isArray(config[section]) ? <p>{t('This section is not an array. Correct it in Advanced JSON.')}</p>
        : entries.length === 0 ? <p>{t(copy.empty)}</p>
        : <table aria-labelledby={`${section}-title`}><thead><tr>{copy.columns.map(label => <th key={label} scope="col">{t(label)}</th>)}</tr></thead>
          <tbody>{entries.map((entry, index) => {
            const name = typeof entry?.name === 'string' && entry.name || t(copy.unnamed)
            const feeds = [entry?.surge && 'Surge', entry?.clash && 'Clash'].filter(Boolean).join(' / ')
            const connections = vps ? vpsConnections(entry) : null
            return <tr key={index}><td>{name}{vps && entry?.relayOnly === true && <small className="relay-label">{t('Relay only')}</small>}</td>{connections ? <>
              <ConnectionCell connection={connections.surge} />
              <ConnectionCell connection={connections.clash} />
            </> : <td>{feeds || t('Not set')}</td>}
              <td><button type="button" aria-label={t('Edit {name}', { name })} disabled={busy} onClick={() => edit(section, index)}>{t('Edit')}</button></td>
            </tr>
          })}</tbody></table>}
    </div>
  </section>
}
