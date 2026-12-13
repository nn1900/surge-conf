import { useId, useState } from 'react'
import { useLanguage } from '../../shared/ui.jsx'
import { blankOption, optionKinds, optionRow, secretKey } from './forms.mjs'

export function TextField({ field, prefix, value, change, error }) {
  const { t } = useLanguage()
  const [name, label, kind, hint, placeholder] = field
  const id = `${prefix}-${name}`
  return <div className="field">
    <label htmlFor={id}>{t(label)}</label>
    <input id={id} value={value} onChange={event => change(event.target.value)} required={hint === 'Required'}
      type={kind === 'url' ? 'url' : 'text'} inputMode={kind === 'port' || kind === 'positive' ? 'numeric' : undefined}
      placeholder={placeholder && t(placeholder)} spellCheck={false} autoCapitalize="off"
      aria-invalid={error?.id === id || undefined} aria-describedby={hint ? `${id}-hint` : undefined} />
    {hint && <small id={`${id}-hint`}>{t(hint)}</small>}
  </div>
}

export function Flag({ label, selected, change, id, disabled, describedBy }) {
  const { t } = useLanguage()
  return <label className="option-flag"><input id={id} type="checkbox" checked={selected} disabled={disabled} aria-describedby={describedBy} onChange={event => change(event.target.checked)} />{t(label)}</label>
}

export function Options({ rows, change, title, hint, suggestions = {}, list = false, multiline = false, addLabel, sensitive = false, error }) {
  const { t } = useLanguage()
  const id = useId()
  const keys = Object.keys(suggestions)
  const add = addLabel ?? (list ? '+ Add item' : '+ Add entry')
  return <fieldset className="option-group">
    <legend>{t(title)}</legend>
    {hint && <small>{t(hint)}</small>}
    <div className="option-rows">
      {rows.map(row => <OptionRow key={row.id} {...{ row, title, list, multiline, suggestions, sensitive, error }}
        keyList={keys.length ? id : undefined}
        change={next => change(rows.map(item => item.id === row.id ? next : item))}
        remove={() => change(rows.filter(item => item.id !== row.id))} />)}
    </div>
    {!rows.length && <p className="option-empty">{t(list ? 'No items set.' : 'No entries set.')}</p>}
    <button type="button" className="option-add" aria-label={t('{action} to {title}', { action: t(add).slice(2), title: t(title) })}
      onClick={() => change([...rows, { ...optionRow(), fresh: true }])}>{t(add)}</button>
    {!!keys.length && <datalist id={id}>{keys.map(key => <option key={key} value={key} />)}</datalist>}
  </fieldset>
}

function OptionRow({ row, title, list, multiline, suggestions, sensitive, keyList, change, remove, error }) {
  const { t } = useLanguage()
  const { kind, value } = row.option
  const [revealed, reveal] = useState(false)
  const [edited, setEdited] = useState(false)
  const id = `option-${row.id}`
  const masked = sensitive || secretKey(row.name)
  const large = kind === 'text' && (/[\r\n]/.test(value) || (multiline && !masked))
  const nested = kind === 'object' || kind === 'list'
  const changeValue = value => { setEdited(true); change({ ...row, option: { kind, value } }) }
  const inputProps = {
    id: `${id}-value`, spellCheck: false, autoCapitalize: 'off', value,
    'aria-label': t('{title} value', { title: t(title) }), 'aria-invalid': error?.id === `${id}-value` || undefined,
    onChange: event => changeValue(event.target.value),
  }
  return <div className={`option-row${list ? ' option-list-item' : ''}`}>
    {!list && <input id={`${id}-name`} aria-label={t('{title} entry name', { title: t(title) })} aria-invalid={error?.id === `${id}-name` || undefined}
      placeholder={t('Name')} value={row.name} autoFocus={row.fresh} list={row.fresh ? keyList : undefined} spellCheck={false} autoCapitalize="off"
      onChange={event => change({ ...row, name: event.target.value })}
      onBlur={() => { const name = row.name.trim(); if (row.fresh && !edited && Object.hasOwn(suggestions, name) && suggestions[name] !== kind) change({ ...row, option: blankOption(suggestions[name]) }) }} />}
    <select aria-label={t('{title} value type', { title: t(title) })} value={kind} autoFocus={list && row.fresh}
      onChange={event => { setEdited(true); reveal(false); change({ ...row, option: blankOption(event.target.value) }) }}>
      {Object.entries(optionKinds).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
    </select>
    <div className={`option-value${nested ? ' option-nested' : large ? ' option-multiline' : ''}`}>
      {nested ? <Options rows={value} change={changeValue} title={kind === 'list' ? 'List items' : 'Object entries'} list={kind === 'list'} sensitive={masked} error={error} />
        : kind === 'boolean' ? <Flag id={`${id}-value`} label="Enabled" selected={value} change={changeValue} />
        : kind === 'null' ? <small>{t('No value (null)')}</small>
        : large ? <textarea {...inputProps} rows={2} />
        : <><input {...inputProps} type={kind === 'number' ? 'number' : masked && !revealed ? 'password' : 'text'} step={kind === 'number' ? 'any' : undefined} />
          {kind === 'text' && masked && <button type="button" className="plain option-reveal" onClick={() => reveal(!revealed)}>{t(revealed ? 'Hide' : 'Show')}</button>}</>}
    </div>
    <button type="button" className="plain danger option-remove" onClick={remove}>{t('Remove')}</button>
  </div>
}

export function EntryFields({ definitions, model, change, prefix, section, error }) {
  const { t } = useLanguage()
  return definitions.map(field => {
    const [key, title, kind, hint, suggestions] = field
    const update = value => change({ ...model, input: { ...model.input, [key]: value } })
    const id = `${prefix}-${key}`
    if (kind === 'boolean') return <div className="field" key={key}>
      <Flag id={id} label={title} selected={model.input[key]} change={update} describedBy={hint ? `${id}-hint` : undefined} />
      {hint && <small id={`${id}-hint`}>{t(hint)}</small>}
    </div>
    return kind === 'object' ? <Options key={key} rows={model.input[key]} change={update} {...{ title, hint, suggestions, error }} addLabel={section === 'vps' ? '+ Add parameter' : undefined} />
      : <TextField key={key} {...{ field, prefix, error }} value={model.input[key]} change={update} />
  })
}
