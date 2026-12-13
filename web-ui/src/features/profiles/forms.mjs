import { hostPinKeys, readHostPins } from '../../../../lib/host-pins.mjs'
import { fields, fieldError, isObject } from './schema.mjs'

let sequence = 0
export const rowId = () => ++sequence
export const profileEntries = (config, section) => Array.isArray(config?.[section]) ? config[section] : []
export function vpsConnections(entry) {
  const engines = entry?.engines ?? ['surge', 'clash']
  const connection = (engine, protocol, server, port) => {
    const host = typeof server === 'string' && server.includes(':') && !server.startsWith('[') ? `[${server}]` : server
    return { enabled: Array.isArray(engines) && engines.includes(engine), protocol, address: host && Number.isInteger(port) ? `${host}:${port}` : host }
  }
  return {
    surge: connection('surge', entry?.surgeType ?? entry?.type, entry?.surgeServer ?? entry?.server, entry?.surgePort ?? entry?.port),
    clash: connection('clash', entry?.type, entry?.server, entry?.port),
  }
}
export const optionKinds = { text: 'Text', number: 'Number', boolean: 'True / false', object: 'Object', list: 'List', null: 'Null' }
export const secretKey = name => /(?:^|[-_])(?:psk|password|passwd|secret|token|key|uuid)(?:$|[-_])|(?:auth|private|api)key$/i.test(name)

export class FormProblem extends Error {
  constructor(message, id, values) {
    super(message)
    this.id = id
    this.values = values
  }
}

export function optionModel(value) {
  if (value === null) return { kind: 'null', value: null }
  if (Array.isArray(value)) return { kind: 'list', value: value.map(item => optionRow('', item)) }
  if (isObject(value)) return { kind: 'object', value: optionRows(value) }
  if (typeof value === 'boolean') return { kind: 'boolean', value }
  if (typeof value === 'number') return { kind: 'number', value: String(value) }
  return { kind: 'text', value: value ?? '' }
}
export const optionRow = (name = '', value = '') => ({ id: rowId(), name, option: optionModel(value), fresh: false })
export const optionRows = value => isObject(value) ? Object.entries(value).map(([key, item]) => optionRow(key, item)) : []
export const blankOption = kind => ({ kind, value: { text: '', number: '', boolean: false, object: [], list: [], null: null }[kind] })

export function readOptions(rows, title, list = false) {
  const entries = new Map()
  const values = []
  for (const row of rows) {
    const id = `option-${row.id}`
    if (!list && !row.name.trim()) throw new FormProblem('{title}: enter a name or remove the empty row.', `${id}-name`, { title })
    if (!list && entries.has(row.name)) throw new FormProblem('{title}: use each name only once.', `${id}-name`, { title })
    const { kind, value } = row.option
    let result = value
    if (kind === 'object' || kind === 'list') result = readOptions(value, kind === 'list' ? 'List items' : 'Object entries', kind === 'list')
    if (kind === 'number') {
      if (value === '' || !Number.isFinite(Number(value))) throw new FormProblem('{title}: enter a number.', `${id}-value`, { title })
      result = Number(value)
    }
    if (list) values.push(result)
    else entries.set(row.name, result)
  }
  return list ? values : Object.fromEntries(entries)
}

const definitions = (section, home = false) => {
  const { basic, advanced = [], routing = [], surgeOverrides = [] } = fields[section]
  return home ? [...basic, ...advanced] : [...basic, ...routing, ...advanced, ...surgeOverrides]
}
export const fieldsFor = definitions
export function entryModel(section, value = {}, { home = false } = {}) {
  const original = isObject(value) ? value : {}
  const input = Object.fromEntries(definitions(section, home).map(([key, , type]) => [key,
    type === 'object' ? optionRows(original[key]) : type === 'boolean' ? original[key] === true : String(original[key] ?? ''),
  ]))
  return { original, input }
}

function setObject(result, key, value) {
  if (value && (Object.keys(value).length || (isObject(result[key]) && !Object.keys(result[key]).length))) result[key] = value
  else delete result[key]
}

function readField(result, [key, title, type, hint], raw, id) {
  if (type === 'boolean') {
    if (raw || Object.hasOwn(result, key)) result[key] = raw
    return
  }
  if (hint !== 'Required' && !raw.trim() && !(type === 'suffix' && (raw || Object.hasOwn(result, key)))) {
    if (!(result[key] === '' && (type === 'text' || type === 'regex'))) delete result[key]
    return
  }
  let value = raw
  if (type === 'port' || type === 'positive') value = /^\d+$/.test(raw.trim()) ? Number(raw) : NaN
  const error = fieldError(value, type)
  if (error) throw new FormProblem(`{field} ${error}`, id, { field: title })
  if (key === 'surgeFilter' && value.includes(',')) throw new FormProblem('Surge filter override cannot contain a comma.', id)
  if (key === 'clashFilter' && value.includes('`')) throw new FormProblem('Clash filter override cannot contain a backtick.', id)
  result[key] = value
}

export function readEntry(section, model, prefix = 'edit', { home = false } = {}) {
  const result = { ...model.original }
  for (const field of definitions(section, home)) {
    const [key, title, type] = field
    if (type === 'object') setObject(result, key, readOptions(model.input[key], title))
    else readField(result, field, model.input[key], `${prefix}-${key}`)
  }
  return result
}

export function homeNodeModel(value) {
  const original = entryModel('vps', value, { home: true })
  return { id: rowId(), ...original, engines: Array.isArray(value?.engines) ? value.engines : ['surge', 'clash'] }
}

const tailFields = [['name', 'Tailscale policy name', 'text', 'Required', 'Tailnet'], ['section', 'Tailscale section name', 'text', 'Required', 'personal']]
export const tailscaleFields = tailFields
export const homeFields = [['group', 'Exit group name', 'text', 'Required', 'Home Exit'], ['name', 'Hop group name', 'text', 'Required', 'Via Home']]

function homeModel(home = {}) {
  const { name, section, ...extras } = isObject(home?.tailscale) ? home.tailscale : {}
  return {
    original: home,
    group: String(home?.group ?? ''),
    name: String(home?.via?.name ?? ''),
    hops: Array.isArray(home?.via?.hops) ? home.via.hops.map(value => ({ id: rowId(), value })) : [],
    nodes: Array.isArray(home?.nodes) ? home.nodes.map(homeNodeModel) : [],
    tail: { enabled: isObject(home?.tailscale), name: String(name ?? ''), section: String(section ?? ''), options: optionRows(extras) },
  }
}

export function settingsModel(config) {
  const general = Object.fromEntries(fields.settings.basic.filter(field => field[2] !== 'object').map(([key]) => [key, String(config[key] ?? '')]))
  const pins = readHostPins(config.vars)
  const vars = isObject(config.vars) ? Object.fromEntries(Object.entries(config.vars).filter(([key]) => !hostPinKeys.includes(key))) : {}
  return { general, pins, hostText: pins.text, vars: optionRows(vars), homeEnabled: isObject(config.macminitw), home: homeModel(config.macminitw) }
}

function readHome(model, config) {
  const result = { ...model.original }
  const via = { ...model.original?.via }
  for (const field of homeFields) readField(field[0] === 'group' ? result : via, field, model[field[0]], `home-${field[0]}`)
  if (!model.hops.length) throw new FormProblem('Add at least one home exit hop.', 'add-hop')
  const names = new Set(['DIRECT', ...profileEntries(config, 'vps').map(entry => entry?.name)])
  via.hops = model.hops.map(hop => {
    if (!hop.value || !names.has(hop.value)) throw new FormProblem('Choose an existing VPS or DIRECT as a hop.', `hop-${hop.id}`)
    return hop.value
  })
  result.via = via
  const nodes = model.nodes.map(entry => {
    const output = readEntry('vps', entry, `home-node-${entry.id}`, { home: true })
    if (!entry.engines.some(engine => engine === 'surge' || engine === 'clash')) throw new FormProblem('Choose Surge, Clash, or both for this home node.', `engines-${entry.id}`)
    if (Object.hasOwn(output, 'engines') || entry.engines.length !== 2) output.engines = entry.engines
    return output
  })
  if (!model.tail.enabled && !nodes.some(entry => (entry.engines ?? ['surge']).includes('surge'))) throw new FormProblem('Add a Surge home node or enable a Tailscale policy.', 'add-home-node')
  if (nodes.length || Object.hasOwn(result, 'nodes')) result.nodes = nodes
  if (model.tail.enabled) {
    const tail = readOptions(model.tail.options, 'Tailscale options')
    for (const field of tailFields) readField(tail, field, model.tail[field[0]], `tail-${field[0]}`)
    result.tailscale = { name: tail.name, section: tail.section, ...tail }
  } else delete result.tailscale
  return result
}

export function readSettings(model, config) {
  const result = { ...config }
  for (const field of fields.settings.basic.filter(field => field[2] !== 'object')) readField(result, field, model.general[field[0]], `settings-${field[0]}`)
  const vars = readOptions(model.vars, 'Template variables')
  if (hostPinKeys.some(key => Object.hasOwn(vars, key))) throw new FormProblem('Edit host pins in the shared Host pins field.', 'settings-host-pins')
  const pins = model.hostText === model.pins.text ? model.pins : readHostPins({ HOST_PINS: model.hostText })
  if (pins.error) throw new FormProblem(pins.error, 'settings-host-pins')
  if (pins.present) vars.HOST_PINS = pins.text
  setObject(result, 'vars', vars)
  if (model.homeEnabled) result.macminitw = readHome(model.home, config)
  else delete result.macminitw
  return result
}
