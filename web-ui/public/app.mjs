import { hostPinKeys, normalizeHostPins, readHostPins } from '../../lib/host-pins.mjs'
import { fields, fieldError, isObject, validateConfig } from './config.mjs'
import { detectLocale, languageKey, locales, localizeDiagnostic, translate } from './i18n.mjs'

const icons = {
  server: '<rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 6.5h.01M7 17.5h.01"/>',
  feed: '<path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16M4 20h.01"/>',
  settings: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2.5" fill="#192b40"/><circle cx="15" cy="17" r="2.5" fill="#192b40"/>',
  code: '<path d="m8 6-6 6 6 6m8-12 6 6-6 6m-3-14-2 16"/>',
  file: '<path d="M6 3h8l4 4v14H6zM14 3v5h4m-9 5h6m-6 4h6"/>',
  route: '<circle cx="5" cy="5" r="2"/><circle cx="19" cy="19" r="2"/><path d="M7 5h10a3.5 3.5 0 0 1 0 7H7a3.5 3.5 0 0 0 0 7h10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  refresh: '<path d="M20 10a8 8 0 1 0-2 7m2-12v5h-5"/>',
  save: '<path d="M4 4h13l3 3v13H4zM8 4v6h8V4M8 20v-6h8v6"/>',
  generate: '<path d="M4 4h8l4 4v4m-4-8v5h4M4 4v16h8m1-3h8m-4-4 4 4-4 4"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
}
const $ = id => document.getElementById(id)
const languageMenu = $('language')
const staticText = [...document.querySelectorAll('[data-i18n]')].map(el => [el, el.textContent])
const staticLabels = [...document.querySelectorAll('[data-i18n-label]')].map(el => [el, el.getAttribute('aria-label')])
const settingsForm = $('settings-form')
const localizedFields = new WeakMap()
const browserLocale = () => detectLocale([...navigator.languages, navigator.language])
let locale = browserLocale()
let preference = 'auto'
try {
  const stored = localStorage.getItem(languageKey)
  if (locales.includes(stored)) preference = stored
} catch { /* Storage may be unavailable in private browsing. */ }
const t = (key, values) => translate(locale, key, values)
const diagnostic = message => localizeDiagnostic(locale, message)

function applyLanguage() {
  locale = preference === 'auto' ? browserLocale() : preference
  document.documentElement.lang = locale
  languageMenu.value = preference
  for (const [el, key] of staticText) el.textContent = t(key)
  for (const [el, key] of staticLabels) el.setAttribute('aria-label', t(key))
  for (const el of settingsForm.querySelectorAll('*')) for (const apply of localizedFields.get(el)?.values() ?? []) apply()
}

const node = (tag, text = '') => {
  const el = document.createElement(tag)
  el.textContent = text
  return el
}
function localText(el, message, target = 'textContent') {
  const apply = () => {
    const text = typeof message === 'function' ? message() : t(message)
    if (target === 'aria-label') el.setAttribute(target, text)
    else el[target] = text
  }
  if (!localizedFields.has(el)) localizedFields.set(el, new Map())
  localizedFields.get(el).set(target, apply)
  apply()
  return el
}
const localNode = (tag, message) => localText(node(tag), message)
const pretty = value => JSON.stringify(value, null, 2)
for (const el of document.querySelectorAll('[data-icon]')) {
  el.innerHTML = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[el.dataset.icon]}</svg>`
}

let config = null
let clashService
let revision = null
let saved = ''
let busy = false
let editing = null
let settingsSource = null
let settingsBaseline = null
let settingsReaders = new Map()
const editor = $('editor')
const formState = () => JSON.stringify([...settingsForm.querySelectorAll('input, textarea, select')].map(el => el.type === 'checkbox' ? el.checked : el.value))
const settingsPending = () => settingsBaseline !== null && settingsBaseline !== formState()
const dirty = () => config !== null && (settingsPending() || JSON.stringify(config) !== saved)
const listOf = section => Array.isArray(config?.[section]) ? config[section] : []

let activeNotice = () => ''
function notice(message = '', error = false) {
  activeNotice = typeof message === 'function' ? message : () => diagnostic(message)
  $('notice').dataset.error = error
  drawNotice()
}

function drawNotice() {
  const message = activeNotice()
  $('notice').textContent = message
  $('notice').hidden = !message
}

function updateState() {
  const unsaved = dirty()
  const state = t(busy ? (config ? 'Working…' : 'Loading…') : !config ? 'Unavailable' : unsaved ? 'Unsaved changes' : revision === null ? 'New file' : 'Saved on disk')
  for (const id of ['file-state', 'settings-file-state']) {
    $(id).textContent = state
    $(id).dataset.dirty = unsaved
  }
  const pending = settingsPending()
  for (const id of ['settings-reset', 'settings-apply']) $(id).disabled = busy || !pending
  settingsForm.inert = busy
  $('save').disabled = busy || !config || (!unsaved && revision !== null)
  $('open-generate').disabled = busy || !config
  $('reload').disabled = busy
  for (const button of document.querySelectorAll('[data-edit]')) button.disabled = busy || !config
}

async function api(method, data, endpoint = '/api/config') {
  const headers = { 'x-surge-config': '1' }
  if (data !== undefined) headers['content-type'] = 'application/json'
  let res, result
  try {
    res = await fetch(endpoint, { method, headers, body: data === undefined ? undefined : JSON.stringify(data) })
    result = await res.json()
  } catch {
    throw new Error('Could not reach the local editor server. Check that it is running.')
  }
  if (!res.ok) throw new Error(result.error)
  return result
}

function drawList(section) {
  const list = listOf(section)
  const target = $(`${section}-list`)
  const vps = section === 'vps'
  $(`${section}-count`).textContent = config ? new Intl.NumberFormat(locale).format(list.length) : ''
  if (!config) return target.replaceChildren(node('p', t(busy ? (vps ? 'Loading VPS nodes…' : 'Loading subscriptions…') : 'Configuration could not be loaded.')))
  if (Object.hasOwn(config, section) && !Array.isArray(config[section])) {
    return target.replaceChildren(node('p', t('This section is not an array. Correct it in Advanced JSON.')))
  }
  if (!list.length) {
    return target.replaceChildren(node('p', t(vps ? 'No VPS nodes yet. Add a server to include it in your profiles.' : 'No subscriptions yet. Add a provider to include its feeds.')))
  }
  const table = node('table')
  table.setAttribute('aria-labelledby', `${section}-title`)
  const head = table.createTHead().insertRow()
  for (const label of vps ? ['Name', 'Type', 'Address', 'Edit'] : ['Provider', 'Feeds', 'Edit']) {
    const cell = node('th', t(label))
    cell.scope = 'col'
    head.append(cell)
  }
  const body = table.createTBody()
  for (const [i, raw] of list.entries()) {
    const entry = isObject(raw) ? raw : {}
    const name = typeof entry.name === 'string' && entry.name ? entry.name : t(vps ? 'Unnamed VPS node' : 'Unnamed subscription')
    const tr = body.insertRow()
    const text = value => typeof value === 'string' && value ? value : ''
    const host = text(entry.server)
    const address = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
    const endpoint = Number.isInteger(entry.port) && host ? `${address}:${entry.port}` : host
    const feeds = [entry.surge && 'Surge', entry.clash && 'Clash'].filter(Boolean).join(' / ')
    for (const value of [name, ...(vps ? [text(entry.type), endpoint] : [feeds])]) tr.insertCell().textContent = value || t('Not set')
    const button = node('button', t('Edit'))
    button.type = 'button'
    button.dataset.edit = section
    button.dataset.index = i
    button.setAttribute('aria-label', t('Edit {name}', { name }))
    tr.insertCell().append(button)
  }
  target.replaceChildren(table)
}

const copyClashUrl = $('copy-clash-url')
let copyReset

function drawCopyState(copied) {
  copyClashUrl.dataset.copied = copied
  copyClashUrl.title = t(copied ? 'Clash URL copied.' : 'Copy Clash URL')
  copyClashUrl.querySelector('[data-icon="copy"]').hidden = copied
  copyClashUrl.querySelector('[data-icon="check"]').hidden = !copied
  $('clash-copy-status').textContent = copied ? t('Clash URL copied.') : ''
}

copyClashUrl.addEventListener('click', async () => {
  const link = $('clash-lan-link')
  const url = link.getAttribute('href')
  if (!url) return
  clearTimeout(copyReset)
  try {
    await navigator.clipboard.writeText(url)
    drawCopyState(true)
    copyReset = setTimeout(() => drawCopyState(false), 2000)
  } catch {
    drawCopyState(false)
    const range = document.createRange()
    range.selectNodeContents(link)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    notice('Could not copy automatically. The URL is selected so you can copy it manually.', true)
  }
})

function drawClashStatus() {
  const running = clashService?.running === true
  const url = running ? clashService.lanUrl : null
  const state = clashService === undefined ? 'Checking status…' : clashService === null ? 'Status unavailable' : running ? 'Running' : 'Not running'
  $('clash-dot').dataset.running = running
  $('clash-state').textContent = t(state)
  const link = $('clash-lan-link')
  const stillCopied = copyClashUrl.dataset.copied === 'true' && url === link.getAttribute('href')
  if (url) link.href = url
  else link.removeAttribute('href')
  link.textContent = url ?? ''
  $('clash-lan-address').hidden = !url
  $('clash-no-lan').hidden = !running || !!url
  drawCopyState(stillCopied)
}

async function loadClashStatus() {
  try {
    clashService = await api('GET', undefined, '/api/clash-status')
  } catch {
    clashService = null
  }
  drawClashStatus()
}

function render() {
  drawClashStatus()
  drawList('vps')
  drawList('subscriptions')
  $('relay-name').textContent = typeof config?.relayGroup === 'string' ? config.relayGroup : 'Relay'
  syncSettingsForm()
  updateState()
}

async function load() {
  busy = true
  notice()
  updateState()
  drawClashStatus()
  void loadClashStatus()
  try {
    ({ config, revision } = await api('GET'))
    settingsBaseline = null
    saved = JSON.stringify(config)
    if (revision === null) notice('No configuration file exists yet. Save to create conf-gen.json.')
  } catch (error) {
    notice(() => t('Could not load configuration: {reason}', { reason: diagnostic(error.message) }), true)
  } finally {
    busy = false
    render()
  }
}

async function save() {
  if (!config || busy) return
  if (settingsPending() && !applySettings(false)) return
  const problem = validateConfig(config)
  if (problem) return notice(problem, true)
  busy = true
  notice()
  updateState()
  try {
    const hasPrevious = revision !== null
    const normalized = normalizeHostPins(config)
    const result = await api('PUT', { config: normalized, revision })
    revision = result.revision
    config = normalized
    saved = JSON.stringify(config)
    notice(hasPrevious ? 'Configuration saved. The previous version is in .backups/.' : 'Configuration saved to conf-gen.json.')
  } catch (error) {
    notice(() => t('Could not save configuration: {reason}', { reason: diagnostic(error.message) }), true)
  } finally {
    busy = false
    render()
  }
}

const generateDialog = $('generate-dialog')
const generateForm = $('generate-form')
const profileLabels = { macos: 'Surge Mac', ios: 'Surge iOS', clash: 'Clash' }
const selectedProfiles = () => [...generateForm.querySelectorAll('input[name="profile"]:checked')].map(input => input.value)

function generationState() {
  const profiles = selectedProfiles()
  const hasSurge = profiles.some(profile => profile !== 'clash')
  const unsaved = revision === null || dirty()
  $('profile-options').disabled = busy
  $('sync-icloud').disabled = busy || !hasSurge
  if (!hasSurge) $('sync-icloud').checked = false
  $('sync-hint').textContent = t(hasSurge
    ? 'Publish the selected Surge profiles to Surge’s iCloud Drive folder. Clash stays local.'
    : 'Select a Surge profile to enable iCloud sync. Clash stays local.')
  $('close-generate').disabled = busy
  $('cancel-generate').disabled = busy
  $('submit-generate').disabled = busy || unsaved || !profiles.length
  $('submit-generate').textContent = t(busy ? 'Generating…' : 'Generate')
  const message = busy ? 'Generating the selected profiles…' : unsaved ? 'Save your configuration before generating profiles.' : !profiles.length ? 'Select at least one profile to generate.' : ''
  $('generate-status').textContent = t(message)
  $('generate-status').hidden = !message
}

$('open-generate').addEventListener('click', () => {
  generateForm.reset()
  $('generate-error').hidden = true
  generationState()
  generateDialog.showModal()
})
generateForm.addEventListener('change', () => {
  $('generate-error').hidden = true
  generationState()
})
for (const id of ['close-generate', 'cancel-generate']) $(id).addEventListener('click', () => generateDialog.close())
generateDialog.addEventListener('cancel', event => { if (busy) event.preventDefault() })
generateForm.addEventListener('submit', async event => {
  event.preventDefault()
  if ($('submit-generate').disabled) return
  const profiles = selectedProfiles()
  const sync = $('sync-icloud').checked
  busy = true
  $('generate-error').hidden = true
  notice()
  updateState()
  generationState()
  try {
    const result = await api('POST', { profiles, sync, revision }, '/api/generate')
    generateDialog.close()
    notice(() => {
      const names = new Intl.ListFormat(locale).format(result.profiles.map(profile => profileLabels[profile]))
      return t(result.synced ? 'Generated {profiles}. Selected Surge profiles synced to iCloud.' : 'Generated {profiles}.', { profiles: names })
    })
  } catch (error) {
    $('generate-error').textContent = diagnostic(error.message)
    $('generate-error').hidden = false
  } finally {
    busy = false
    updateState()
    generationState()
    $(generateDialog.open ? 'submit-generate' : 'open-generate').focus()
  }
})

const optionKinds = { text: 'Text', number: 'Number', boolean: 'True / false', object: 'Object', list: 'List', null: 'Null' }
const optionKind = value => value === null ? 'null' : Array.isArray(value) ? 'list' : typeof value === 'string' ? 'text' : typeof value
const secretKey = key => /(?:^|[-_])(?:psk|password|passwd|secret|token|key|uuid)(?:$|[-_])|(?:auth|private|api)key$/i.test(key)
let nextOptionId = 0

class OptionError extends Error {
  constructor(message, control) {
    super(message)
    this.control = control
  }
}

function optionButton(text, className = '') {
  const button = localNode('button', text)
  button.type = 'button'
  button.className = className
  return button
}

function optionGroup({ title, value, hint, suggestions = {}, list = false, multiline = false, addLabel, sensitive = false, choices }) {
  const group = node('fieldset')
  group.className = 'option-group'
  group.append(localNode('legend', title))
  if (hint) group.append(localNode('small', hint))
  const rows = node('div')
  rows.className = 'option-rows'
  const entries = new Map()
  const empty = localNode('p', list ? 'No items set.' : 'No entries set.')
  empty.className = 'option-empty'
  const addText = addLabel ?? (list ? '+ Add item' : '+ Add entry')
  const add = optionButton(addText, 'option-add')
  group.append(rows, empty, add)
  localText(add, () => t('{action} to {title}', { action: t(addText).slice(2), title: t(title) }), 'aria-label')
  const knownKeys = Object.keys(suggestions)
  const keyList = node('datalist')
  if (knownKeys.length) {
    keyList.id = `option-keys-${++nextOptionId}`
    for (const key of knownKeys) keyList.append(node('option', key))
    group.append(keyList)
  }

  function addRow(name, value, fresh = false) {
    const row = node('div')
    row.className = 'option-row'
    const key = node('input')
    key.value = name
    localText(key, 'Name', 'placeholder')
    key.autocapitalize = 'off'
    key.spellcheck = false
    localText(key, () => t('{title} entry name', { title: t(title) }), 'aria-label')
    if (fresh && keyList.id) key.setAttribute('list', keyList.id)
    const type = node('select')
    localText(type, () => t('{title} value type', { title: t(title) }), 'aria-label')
    for (const [kind, kindLabel] of Object.entries(optionKinds)) {
      const option = localNode('option', kindLabel)
      option.value = kind
      type.append(option)
    }
    const remove = optionButton('Remove', 'plain danger option-remove')
    const valueBox = node('div')
    valueBox.className = 'option-value'
    row.append(...(list ? [] : [key]), ...(choices ? [] : [type]), valueBox, remove)
    if (choices) row.classList.add('option-choice')
    else if (list) row.classList.add('option-list-item')
    type.value = optionKind(value)
    let readValue, primary, reveal
    let pristine = fresh
    valueBox.addEventListener('input', () => { pristine = false })
    valueBox.addEventListener('change', () => { pristine = false })

    function showValue(current) {
      const kind = type.value
      valueBox.replaceChildren()
      valueBox.classList.remove('option-nested', 'option-multiline')
      reveal = null
      if (choices) {
        const select = node('select')
        localText(select, title, 'aria-label')
        const updateChoices = selected => {
          const values = new Set(['', ...choices()])
          if (selected) values.add(selected)
          select.replaceChildren(...[...values].map(value => {
            const option = value ? node('option', value) : localNode('option', 'Choose a hop')
            option.value = value
            return option
          }))
          select.value = selected ?? ''
        }
        updateChoices(current)
        select.addEventListener('focus', () => updateChoices(select.value))
        primary = select
        valueBox.append(select)
        readValue = () => {
          if (!choices().includes(select.value)) throw new OptionError('Choose an existing VPS or DIRECT as a hop.', select)
          return select.value
        }
        return
      }
      if (kind === 'object' || kind === 'list') {
        valueBox.classList.add('option-nested')
        const nested = optionGroup({ title: kind === 'object' ? 'Object entries' : 'List items', list: kind === 'list', value: current, sensitive: sensitive || secretKey(key.value) })
        valueBox.append(nested.group)
        readValue = nested.read
        return
      }
      if (kind === 'null') {
        valueBox.append(localNode('small', 'No value (null)'))
        readValue = () => null
        return
      }
      const checkbox = kind === 'boolean'
      const longText = kind === 'text' && (/\r|\n/.test(current ?? '') || (multiline && !sensitive && !secretKey(key.value)))
      const input = node(longText ? 'textarea' : 'input')
      primary = input
      input.spellcheck = false
      input.autocapitalize = 'off'
      localText(input, () => t('{title} value', { title: t(title) }), 'aria-label')
      if (checkbox) {
        input.type = 'checkbox'
        input.checked = current === true
        const flag = node('label')
        flag.className = 'option-flag'
        flag.append(input, localNode('span', 'Enabled'))
        valueBox.append(flag)
      } else {
        if (longText) {
          input.rows = 2
          valueBox.classList.add('option-multiline')
        }
        if (kind === 'number') {
          input.type = 'number'
          input.step = 'any'
        }
        input.value = current ?? ''
        valueBox.append(input)
        if (kind === 'text' && !longText) {
          reveal = optionButton('Show', 'plain option-reveal')
          reveal.addEventListener('click', () => {
            const masked = input.type === 'password'
            input.type = masked ? 'text' : 'password'
            localText(reveal, masked ? 'Hide' : 'Show')
          })
          valueBox.append(reveal)
          maskValue()
        }
      }
      const presented = input.value
      readValue = () => {
        if (checkbox) return input.checked
        if (kind !== 'number') return input.value === presented && typeof current === 'string' ? current : input.value
        if (!Number.isFinite(input.valueAsNumber)) throw new OptionError(t('{title}: enter a number.', { title: t(title) }), input)
        return input.valueAsNumber
      }
    }
    function maskValue() {
      if (!reveal) return
      const masked = sensitive || secretKey(key.value)
      primary.type = masked ? 'password' : 'text'
      localText(reveal, 'Show')
      reveal.hidden = !masked
    }
    key.addEventListener('change', () => {
      const candidate = key.value.trim()
      if (pristine && Object.hasOwn(suggestions, candidate) && type.value !== suggestions[candidate]) {
        type.value = suggestions[candidate]
        showValue()
      } else if (multiline && type.value === 'text' && (sensitive || secretKey(key.value)) && primary.tagName === 'TEXTAREA') {
        showValue(primary.value)
      } else maskValue()
    })
    type.addEventListener('change', () => {
      pristine = false
      showValue()
    })
    remove.addEventListener('click', () => {
      const nextFocus = (row.nextElementSibling ?? row.previousElementSibling)?.querySelector('input, select')
      entries.delete(row)
      row.remove()
      empty.hidden = entries.size > 0
      group.dispatchEvent(new Event('optionchange', { bubbles: true }))
      const target = nextFocus ?? add
      target.focus()
    })
    showValue(value)
    entries.set(row, { key, readValue: () => readValue() })
    rows.append(row)
    empty.hidden = true
    if (fresh) {
      const target = choices ? primary : list ? type : key
      target.focus()
    }
  }

  if (list) {
    for (const item of value ?? []) addRow('', item)
  } else if (isObject(value)) {
    for (const [name, item] of Object.entries(value)) addRow(name, item)
  }
  add.addEventListener('click', () => {
    addRow('', '', true)
    group.dispatchEvent(new Event('optionchange', { bubbles: true }))
  })
  const read = () => {
    if (list) return [...entries.values()].map(entry => entry.readValue())
    const properties = new Map()
    for (const { key, readValue } of entries.values()) {
      if (!key.value.trim()) throw new OptionError(t('{title}: enter a name or remove the empty row.', { title: t(title) }), key)
      if (properties.has(key.value)) throw new OptionError(t('{title}: use each name only once.', { title: t(title) }), key)
      properties.set(key.value, readValue())
    }
    return Object.fromEntries(properties)
  }
  return { group, read }
}

function fieldControl(definition, value, prefix = 'edit') {
  const [key, title, type, hint, placeholder] = definition
  const wrapper = node('div')
  wrapper.className = 'field'
  const label = localNode('label', title)
  label.htmlFor = `${prefix}-${key}`
  const control = node(type === 'object' ? 'textarea' : 'input')
  control.id = label.htmlFor
  control.name = key
  if (control.tagName === 'INPUT') {
    if (type === 'url') control.type = 'url'
    if (type === 'port' || type === 'positive') control.inputMode = 'numeric'
  }
  control.spellcheck = false
  control.autocapitalize = 'off'
  control.value = value === undefined ? '' : type === 'object' ? pretty(value) : String(value)
  control.required = hint === 'Required'
  if (placeholder) localText(control, placeholder, 'placeholder')
  wrapper.append(label, control)
  if (hint) {
    const note = localNode('small', hint)
    note.id = `${control.id}-hint`
    control.setAttribute('aria-describedby', note.id)
    wrapper.append(note)
  }
  return wrapper
}

function flagControl(label, checked) {
  const wrapper = node('label')
  wrapper.className = 'option-flag'
  const input = node('input')
  input.type = 'checkbox'
  input.checked = checked
  wrapper.append(input, localNode('span', label))
  return { wrapper, input }
}

function configuredSection(title, label, value) {
  const group = node('fieldset')
  group.className = 'option-group'
  const { wrapper, input } = flagControl(label, isObject(value))
  const body = node('div')
  body.className = 'settings-fields'
  body.hidden = !input.checked
  input.addEventListener('change', () => { body.hidden = !input.checked })
  group.append(localNode('legend', title), wrapper, body)
  return { group, body, enabled: input }
}

function formFields(target, definitions, initial) {
  const prefix = `option-field-${++nextOptionId}`
  const controls = definitions.map(field => {
    const wrapper = fieldControl(field, initial?.[field[0]], prefix)
    target.append(wrapper)
    return [field, wrapper.querySelector('input')]
  })
  return () => {
    const result = { ...initial }
    for (const [[key, title, type], control] of controls) {
      const value = type === 'port' ? (/^\d+$/.test(control.value.trim()) ? Number(control.value) : NaN) : control.value
      const error = fieldError(value, type)
      if (error) throw new OptionError(t(`{field} ${error}`, { field: t(title) }), control)
      result[key] = value
    }
    return result
  }
}

function homeExitControl(value) {
  const { group, body, enabled } = configuredSection('Home exit', 'Configure a home exit', value)
  const readGroup = formFields(body, [['group', 'Exit group name', 'text', 'Required', 'Home Exit']], value)
  const readVia = formFields(body, [['name', 'Hop group name', 'text', 'Required', 'Via Home']], value?.via)
  const hops = optionGroup({
    title: 'Hops', list: true, addLabel: '+ Add hop', value: Array.isArray(value?.via?.hops) ? value.via.hops : [],
    choices: () => ['DIRECT', ...listOf('vps').map(entry => entry?.name).filter(name => typeof name === 'string' && name)],
    hint: 'Choose VPS nodes as hops, or DIRECT if the client can already reach the home exit.',
  })
  const nodeGroup = node('fieldset')
  nodeGroup.className = 'option-group'
  const nodeRows = node('div')
  nodeRows.className = 'settings-fields'
  const addNode = optionButton('+ Add home node', 'option-add')
  const nodes = new Map()
  nodeGroup.append(localNode('legend', 'Home nodes'), nodeRows, addNode)
  function addHomeNode(value, fresh = false) {
    const entry = node('details')
    entry.open = fresh
    const summary = node('summary')
    const controls = node('div')
    controls.className = 'settings-fields'
    const readBasics = formFields(controls, fields.vps.basic, value)
    const name = controls.querySelector('input')
    localText(summary, () => name.value || t('New home node'))
    name.addEventListener('input', () => { summary.textContent = name.value || t('New home node') })
    const engines = Array.isArray(value?.engines) ? value.engines : ['surge', 'clash']
    const clientGroup = node('fieldset')
    clientGroup.className = 'option-group'
    const surge = flagControl('Surge', engines.includes('surge'))
    const clash = flagControl('Clash', engines.includes('clash'))
    clientGroup.append(localNode('legend', 'Include in'), surge.wrapper, clash.wrapper)
    controls.append(clientGroup)
    const parameters = fields.vps.advanced.map(([key, title, , hint, suggestions]) => {
      const editor = optionGroup({ title, hint, suggestions, value: value?.[key], addLabel: '+ Add parameter' })
      controls.append(editor.group)
      return [key, editor.read]
    })
    const remove = optionButton('Remove home node', 'plain danger option-add')
    remove.addEventListener('click', () => {
      nodes.delete(entry)
      entry.remove()
      nodeGroup.dispatchEvent(new Event('optionchange', { bubbles: true }))
      addNode.focus()
    })
    controls.append(remove)
    entry.append(summary, controls)
    nodes.set(entry, () => {
      const result = readBasics()
      const selected = engines.filter(engine => engine === 'surge' ? surge.input.checked : engine !== 'clash' || clash.input.checked)
      if (surge.input.checked && !selected.includes('surge')) selected.push('surge')
      if (clash.input.checked && !selected.includes('clash')) selected.push('clash')
      if (!surge.input.checked && !clash.input.checked) throw new OptionError('Choose Surge, Clash, or both for this home node.', surge.input)
      if (Object.hasOwn(result, 'engines') || selected.length !== 2) result.engines = selected
      for (const [key, read] of parameters) {
        const value = read()
        if (Object.keys(value).length || (isObject(result[key]) && !Object.keys(result[key]).length)) result[key] = value
        else delete result[key]
      }
      return result
    })
    nodeRows.append(entry)
    if (fresh) {
      name.focus()
      nodeGroup.dispatchEvent(new Event('optionchange', { bubbles: true }))
    }
  }
  if (Array.isArray(value?.nodes)) for (const entry of value.nodes) addHomeNode(entry)
  addNode.addEventListener('click', () => addHomeNode(undefined, true))
  const tailscale = configuredSection('Tailscale', 'Configure a Tailscale policy', value?.tailscale)
  const readTailscale = formFields(tailscale.body, [
    ['name', 'Tailscale policy name', 'text', 'Required', 'Tailnet'],
    ['section', 'Tailscale section name', 'text', 'Required', 'personal'],
  ], value?.tailscale)
  const { name: _name, section: _section, ...otherTailscale } = value?.tailscale ?? {}
  const tailOptions = optionGroup({
    title: 'Tailscale options', value: otherTailscale, addLabel: '+ Add option',
    hint: 'For a per-platform setting, use an Object with ios, macos, or clash entries. Use a List for multiple DNS servers.',
    suggestions: { exitNode: 'text', autoAddMagicDnsRule: 'boolean', authKey: 'text', dnsServer: 'list' },
  })
  tailscale.body.append(tailOptions.group)
  body.append(hops.group, nodeGroup, tailscale.group)
  return { group, read: () => {
    if (!enabled.checked) return undefined
    const result = readGroup()
    const via = readVia()
    via.hops = hops.read()
    if (!via.hops.length) throw new OptionError('Add at least one home exit hop.', hops.group.querySelector('button'))
    result.via = via
    const configuredNodes = [...nodes.values()].map(read => read())
    if (!tailscale.enabled.checked && !configuredNodes.some(node => (node.engines ?? ['surge']).includes('surge'))) {
      throw new OptionError('Add a Surge home node or enable a Tailscale policy.', addNode)
    }
    if (configuredNodes.length || Object.hasOwn(result, 'nodes')) result.nodes = configuredNodes
    if (tailscale.enabled.checked) {
      const { name, section } = readTailscale()
      result.tailscale = { name, section, ...tailOptions.read() }
    } else delete result.tailscale
    return result
  } }
}

function appendField(target, field, original, objectReaders, section, prefix = 'edit') {
  const [key, title, type, hint, suggestions] = field
  const value = original?.[key]
  if (type !== 'object') return target.append(fieldControl(field, value, prefix))
  const addLabel = section === 'vps' ? '+ Add parameter' : key === 'vars' ? '+ Add variable' : undefined
  const { group, read } = key === 'macminitw'
    ? homeExitControl(value)
    : optionGroup({ title, hint, suggestions, value, multiline: key === 'vars', addLabel })
  objectReaders.set(key, read)
  target.append(group)
}

function openEditor(button) {
  const { edit: section, index: idx } = button.dataset
  const index = idx === undefined ? null : Number(idx)
  const isList = section !== 'json'
  if (!isList && settingsPending()) {
    location.hash = 'settings'
    return notice('Apply or reset your settings edits before editing the full JSON.', true)
  }
  if (isList && Object.hasOwn(config, section) && !Array.isArray(config[section])) {
    return notice('Correct this section in Advanced JSON before adding an entry.', true)
  }
  const original = isList ? listOf(section)[index] : config
  const objectReaders = new Map()
  editing = { section, index, original, button, objectReaders }
  const title = $('editor-title')
  const description = $('editor-description')
  const container = $('editor-fields')
  container.replaceChildren()
  $('editor-error').hidden = true
  $('remove').hidden = index === null
  $('remove').textContent = t('Remove')
  delete $('remove').dataset.confirm
  if (section === 'json') {
    title.textContent = t('Advanced JSON')
    description.textContent = t('Edit the entire configuration, including extra fields. It may contain subscription tokens and credentials.')
    container.append(fieldControl(['json', 'Configuration JSON', 'object'], config))
    $('edit-json').className = 'raw-json'
  } else {
    const schema = fields[section]
    title.textContent = t(`${index === null ? 'Add' : 'Edit'} ${schema.single}`)
    description.textContent = t('Apply edits to your draft, then save the configuration to write them to disk.')
    for (const field of schema.basic) appendField(container, field, original, objectReaders, section)
    if (schema.advanced) {
      const details = node('details')
      details.append(node('summary', t('Advanced options')))
      const extras = node('div')
      extras.className = 'advanced-fields'
      for (const field of schema.advanced) appendField(extras, field, original, objectReaders, section)
      details.append(extras)
      container.append(details)
    }
  }
  editor.showModal()
}

function showFieldError(error, message, control) {
  error.textContent = diagnostic(message)
  error.hidden = false
  if (control) {
    for (let details = control.closest('details'); details; details = details.parentElement.closest('details')) details.open = true
    control.setAttribute('aria-invalid', 'true')
    control.focus()
  }
}

function editorError(message, control) {
  return showFieldError($('editor-error'), message, control)
}

function stage(next, message) {
  config = next
  editor.close()
  render()
  notice(message)
}

$('editor-form').addEventListener('submit', event => {
  event.preventDefault()
  const { section, index, original, objectReaders } = editing
  for (const control of $('editor-fields').querySelectorAll('[aria-invalid]')) control.removeAttribute('aria-invalid')
  if (section === 'json') {
    const control = $('edit-json')
    let next
    try { next = JSON.parse(control.value) } catch { return editorError('Enter valid JSON before applying changes.', control) }
    const problem = validateConfig(next)
    if (problem) return editorError(problem, control)
    return stage(next, 'JSON applied to the draft.')
  }
  const schema = fields[section]
  let result
  try { result = readFields([...schema.basic, ...(schema.advanced ?? [])], original, objectReaders, 'edit') } catch (error) {
    if (!(error instanceof OptionError)) throw error
    return editorError(error.message, error.control)
  }
  const entries = [...listOf(section)]
  if (index === null) entries.push(result)
  else entries[index] = result
  stage({ ...config, [section]: entries }, 'Entry applied to the draft.')
})

function readFields(definitions, original, objectReaders, prefix) {
  const result = isObject(original) ? { ...original } : {}
  for (const [key, label, type, hint] of definitions) {
    if (type === 'object') {
      const value = objectReaders.get(key)()
      if (value && (Object.keys(value).length || (isObject(result[key]) && !Object.keys(result[key]).length))) result[key] = value
      else delete result[key]
      continue
    }
    const control = $(`${prefix}-${key}`)
    const raw = control.value
    if (hint !== 'Required' && !raw.trim() && !(type === 'suffix' && (raw || Object.hasOwn(result, key)))) {
      if (result[key] === '' && (type === 'text' || type === 'regex')) continue
      delete result[key]
      continue
    }
    let value = raw
    if (type === 'port' || type === 'positive') value = /^\d+$/.test(raw.trim()) ? Number(raw) : NaN
    const problem = fieldError(value, type)
    if (problem) throw new OptionError(t(`{field} ${problem}`, { field: t(label) }), control)
    if (key === 'surgeFilter' && value.includes(',')) throw new OptionError('Surge filter override cannot contain a comma.', control)
    if (key === 'clashFilter' && value.includes('`')) throw new OptionError('Clash filter override cannot contain a backtick.', control)
    result[key] = value
  }
  return result
}

function syncSettingsForm() {
  $('settings-loading').hidden = !!config || !busy
  $('settings-unavailable').hidden = !!config || busy
  settingsForm.hidden = !config
  if (!config || $('settings-view').hidden || (settingsBaseline !== null && (settingsSource === config || settingsPending()))) return
  resetSettingsForm()
}

function resetSettingsForm() {
  const general = $('settings-general')
  const groups = $('settings-groups')
  general.replaceChildren()
  groups.replaceChildren()
  settingsReaders = new Map()
  const hostField = $('settings-host-pins')
  const savedPins = readHostPins(config.vars)
  hostField.value = savedPins.text
  hostField.oninput = () => showHostPinsError(readHostPins({ HOST_PINS: hostField.value }).error)
  showHostPinsError(savedPins.error)
  const otherVars = Object.fromEntries(Object.entries(config.vars ?? {}).filter(([key]) => !hostPinKeys.includes(key)))
  const displayedConfig = { ...config, vars: otherVars }
  for (const field of fields.settings.basic) {
    const target = field[2] === 'object' ? node('div') : general
    if (target !== general) {
      target.className = 'settings-panel'
      groups.append(target)
    }
    appendField(target, field, displayedConfig, settingsReaders, 'settings', 'settings')
  }
  const readOtherVars = settingsReaders.get('vars')
  settingsReaders.set('vars', () => {
    const vars = readOtherVars()
    if (hostPinKeys.some(key => Object.hasOwn(vars, key))) {
      throw new OptionError('Edit host pins in the shared Host pins field.', hostField)
    }
    const pins = hostField.value === savedPins.text ? savedPins : readHostPins({ HOST_PINS: hostField.value })
    if (pins.error) throw new OptionError(pins.error, hostField)
    if (pins.present || pins.text) vars.HOST_PINS = pins.text
    return vars
  })
  settingsSource = config
  settingsBaseline = formState()
  $('settings-error').hidden = true
}

function showHostPinsError(message) {
  const error = $('host-pins-error')
  localText(error, () => diagnostic(message))
  error.hidden = !message
  if (message) $('settings-host-pins').setAttribute('aria-invalid', 'true')
  else $('settings-host-pins').removeAttribute('aria-invalid')
}

function applySettings(announce = true) {
  const errorEl = $('settings-error')
  errorEl.hidden = true
  for (const control of settingsForm.querySelectorAll('[aria-invalid]')) control.removeAttribute('aria-invalid')
  try {
    config = readFields(fields.settings.basic, config, settingsReaders, 'settings')
  } catch (error) {
    if (!(error instanceof OptionError)) throw error
    if ($('settings-view').hidden) {
      location.hash = 'settings'
      showPage(true)
    }
    if (!announce) notice(error.message, true)
    showFieldError(errorEl, error.message, error.control)
    return false
  }
  settingsSource = config
  settingsBaseline = formState()
  render()
  if (announce) notice('Profile settings applied to the draft.')
  return true
}

for (const event of ['input', 'change', 'optionchange']) settingsForm.addEventListener(event, updateState)
settingsForm.addEventListener('submit', event => {
  event.preventDefault()
  if (!busy && settingsPending()) applySettings()
})
$('settings-reset').addEventListener('click', () => {
  resetSettingsForm()
  updateState()
  $('settings-title').focus()
})

function showPage(navigate = false) {
  const settings = ['#settings', '#settings-title'].includes(location.hash)
  const wasSettings = !$('settings-view').hidden
  $('settings-view').hidden = !settings
  $('overview-view').hidden = settings
  document.querySelector('.skip').href = settings ? '#settings-title' : '#main'
  if (settings) $('settings-nav').setAttribute('aria-current', 'page')
  else $('settings-nav').removeAttribute('aria-current')
  syncSettingsForm()
  updateState()
  if (!navigate) return
  if (settings && !wasSettings) {
    window.scrollTo(0, 0)
    $('settings-title').focus({ preventScroll: true })
  } else if (!settings && wasSettings) {
    document.getElementById(location.hash.slice(1))?.scrollIntoView()
  }
}

$('remove').addEventListener('click', () => {
  const { section, index } = editing
  if (!$('remove').dataset.confirm) {
    $('remove').dataset.confirm = 'true'
    $('remove').textContent = t('Confirm removal')
    return
  }
  const entries = listOf(section).filter((_, i) => index !== i)
  stage({ ...config, [section]: entries }, 'Entry removed from the draft.')
})
$('cancel').addEventListener('click', () => editor.close())
$('close-editor').addEventListener('click', () => editor.close())
editor.addEventListener('close', () => {
  if (!editing) return
  const { button, section, index } = editing
  const target = button.isConnected ? button : document.querySelector(`[data-edit="${section}"][data-index="${index}"]`) ?? document.querySelector(`[data-edit="${section}"]:not([data-index])`)
  target?.focus()
  $('editor-fields').replaceChildren()
  editing = null
})
document.addEventListener('click', event => {
  const button = event.target.closest('button[data-edit]')
  if (button && config && !busy) openEditor(button)
})
$('save').addEventListener('click', save)
$('reload').addEventListener('click', () => {
  if (!dirty() || window.confirm(t('Discard unsaved changes and reload the file?'))) load()
})
window.addEventListener('beforeunload', event => {
  if (dirty()) event.preventDefault()
})
languageMenu.addEventListener('change', () => {
  preference = locales.includes(languageMenu.value) ? languageMenu.value : 'auto'
  try {
    if (preference === 'auto') localStorage.removeItem(languageKey)
    else localStorage.setItem(languageKey, preference)
  } catch { /* Keep the in-memory choice if storage is unavailable. */ }
  applyLanguage()
  render()
  drawNotice()
})
window.addEventListener('hashchange', () => showPage(true))
applyLanguage()
load()
showPage()
