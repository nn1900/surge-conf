import { readHostPins } from '../../../../lib/host-pins.mjs'
import { vpsExtraGroupsError } from '../../../../lib/vps-exit-groups.mjs'

export const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

export const fields = {
  vps: {
    label: 'VPS nodes', single: 'VPS node',
    basic: [
      ['name', 'Name', 'text', 'Required', 'Tokyo VPS'],
      ['type', 'Protocol', 'text', 'Required', 'snell'],
      ['server', 'Server address', 'text', 'Required', 'host.example.com'],
      ['port', 'Port', 'port', 'Required', '443'],
    ],
    routing: [
      ['relayOnly', 'Relay only', 'boolean', 'Use this node in the Relay group, not as an exit.'],
    ],
    advanced: [
      ['params', 'Proxy parameters', 'object', 'Used by Surge and Clash', { psk: 'text', password: 'text', version: 'number', reuse: 'boolean', tfo: 'boolean', 'udp-relay': 'boolean', 'encrypt-method': 'text', 'skip-cert-verify': 'boolean' }],
      ['clashParams', 'Clash overrides', 'object', 'Overrides proxy parameters in Clash', { udp: 'boolean', cipher: 'text', 'skip-cert-verify': 'boolean' }],
    ],
    surgeOverrides: [
      ['surgeType', 'Surge protocol', 'text', 'Leave blank to use the base protocol.', 'anytls'],
      ['surgeServer', 'Surge server address', 'text', 'Leave blank to use the base address.'],
      ['surgePort', 'Surge port', 'port', 'Leave blank to use the base port.'],
      ['surgeParams', 'Surge proxy parameters', 'object', 'Replaces the shared proxy parameters in Surge.', { password: 'text', sni: 'text' }],
    ],
  },
  subscriptions: {
    label: 'Subscriptions', single: 'subscription',
    basic: [
      ['name', 'Provider name', 'text', 'Required', 'Provider One'],
      ['surge', 'Surge feed URL', 'url', 'Required', 'https://example.com/surge.conf'],
      ['clash', 'Clash feed URL', 'url', 'Required', 'https://example.com/clash.yml'],
    ],
    advanced: [
      ['prefix', 'Node name prefix', 'text', '', '[Provider]'],
      ['key', 'Clash provider key', 'text', 'Defaults to a key derived from the name'],
      ['filter', 'Node filter (regex)', 'regex', '', '^(HK|JP|SG)'],
      ['surgeFilter', 'Surge filter override', 'regex', 'Optional; cannot contain a comma'],
      ['clashFilter', 'Clash filter override', 'regex', 'Optional; cannot contain a backtick'],
      ['interval', 'Refresh interval (seconds)', 'positive', '', '3600'],
      ['downloadVia', 'Download policy', 'text', '', 'DIRECT'],
      ['testUrl', 'Health check URL', 'url', '', 'https://cp.cloudflare.com/generate_204'],
      ['surgeParams', 'Surge parameters', 'object', 'Extra options on the Surge policy group', { 'policy-regex-filter': 'text', 'external-policy-modifier': 'text', hidden: 'boolean' }],
      ['clashOverride', 'Clash overrides', 'object', 'Overrides applied to nodes in the Clash feed', { udp: 'boolean', 'skip-cert-verify': 'boolean', 'additional-prefix': 'text', 'additional-suffix': 'text' }],
    ],
  },
  settings: {
    label: 'Profile settings',
    basic: [
      ['relayGroup', 'Relay group name', 'text', 'Policy group used to reach your VPS nodes.', 'Relay'],
      ['outDir', 'Output directory', 'text', 'Path where the generator writes profiles.', '.conf'],
      ['rawSuffix', 'Unfiltered group suffix', 'suffix', 'Appended to unfiltered subscription groups.', ' All'],
      ['vars', 'Template variables', 'object', 'Credential values are masked.', { SURGE_API_KEY: 'text', CLASH_SECRET: 'text' }],
      ['macminitw', 'Home exit', 'object', 'Optional home exit, via hop group and Tailscale settings.'],
    ],
  },
}

export function fieldError(value, type) {
  if (type === 'object') return isObject(value) ? '' : 'must be a JSON object.'
  if (type === 'boolean') return typeof value === 'boolean' ? '' : 'must be a boolean.'
  if (type === 'port') return Number.isInteger(value) && value >= 1 && value <= 65535 ? '' : 'must be an integer from 1 to 65535.'
  if (type === 'positive') return Number.isSafeInteger(value) && value > 0 ? '' : 'must be a positive integer.'
  if (type === 'suffix') return typeof value === 'string' && !/[\r\n]/.test(value) ? '' : 'must be text on one line.'
  if (typeof value !== 'string' || !value.trim() || /[\r\n]/.test(value)) return 'must be nonempty text on one line.'
  if (type === 'url') {
    try { if (['http:', 'https:'].includes(new URL(value).protocol)) return '' } catch {}
    return 'must be an HTTP or HTTPS URL.'
  }
  return ''
}

function checkFields(entry, schema, path) {
  if (!isObject(entry)) return `${path} must be an object.`
  for (const [key, , type, hint] of schema) {
    if (!Object.hasOwn(entry, key) && hint !== 'Required') continue
    if (hint !== 'Required' && entry[key] === '' && (type === 'text' || type === 'regex')) continue
    const error = fieldError(entry[key], type)
    if (error) return `${path}.${key} ${error}`
  }
  return ''
}

export function validateConfig(config) {
  if (!isObject(config)) return 'Configuration must be a JSON object.'
  for (const section of ['vps', 'subscriptions']) {
    if (!Object.hasOwn(config, section)) continue
    if (!Array.isArray(config[section])) return `${section} must be an array.`
    const { basic, advanced, routing = [], surgeOverrides = [] } = fields[section]
    for (const [i, item] of config[section].entries()) {
      const error = checkFields(item, [...basic, ...routing, ...advanced, ...surgeOverrides.filter(([key]) => item?.[key] != null)], `${section}[${i}]`)
      if (error) return error
      if (section === 'vps') {
        const groupError = vpsExtraGroupsError(item.extraGroups)
        if (groupError) return `vps[${i}]: ${groupError}`
      }
      if (section === 'subscriptions') {
        if ((item.surgeFilter ?? item.filter)?.includes(',')) return `${section}[${i}]: Surge filter cannot contain a comma. Set a comma-free Surge override.`
        if ((item.clashFilter ?? item.filter)?.includes('`')) return `${section}[${i}]: Clash filter cannot contain a backtick. Set a backtick-free Clash override.`
      }
    }
  }
  if (Object.hasOwn(config, 'syncMacos')) {
    const hosts = config.syncMacos
    if (!Array.isArray(hosts) || hosts.some(host => typeof host !== 'string' || !/^[A-Za-z0-9_.-]+$/.test(host))) {
      return 'syncMacos must be an array of SSH host aliases.'
    }
  }
  for (const key of ['forbid', 'forbidAllow']) {
    if (!Object.hasOwn(config, key)) continue
    if (!Array.isArray(config[key]) || config[key].some(item => typeof item !== 'string')) return `${key} must be an array of strings.`
  }
  for (const pattern of config.forbid ?? []) {
    try {
      const regex = new RegExp(pattern, 'gm')
      if (regex.test('')) return 'Publish-safety patterns must not match an empty string.'
    } catch { return 'forbid contains an invalid regular expression.' }
  }
  const settingsError = checkFields(config, fields.settings.basic, 'Configuration')
  if (settingsError) return settingsError
  const pinsError = readHostPins(config.vars).error
  if (pinsError) return pinsError
  const home = config.macminitw
  if (!home) return ''
  const viaError = checkFields(home.via, [['name', '', 'text', 'Required']], 'Home exit via group')
  if (viaError) return viaError
  if (fieldError(home.group, 'text')) return 'Home exit requires a group name.'
  const hops = home.via.hops
  const vpsNames = new Set((config.vps ?? []).map(entry => entry.name))
  if (!Array.isArray(hops) || !hops.length || hops.some(hop => hop !== 'DIRECT' && !vpsNames.has(hop))) {
    return 'Home exit hops must list existing VPS names or DIRECT. Update Home exit in Profile settings.'
  }
  if (home.nodes !== undefined && !Array.isArray(home.nodes)) return 'Home exit nodes must be an array.'
  if (!home.nodes?.length && !home.tailscale) return 'Home exit requires a node or a Tailscale policy.'
  for (const [i, entry] of (home.nodes ?? []).entries()) {
    const error = checkFields(entry, [...fields.vps.basic, ...fields.vps.advanced], `Home exit nodes[${i}]`)
    if (error) return error
  }
  if (home.tailscale) return checkFields(home.tailscale, [['name', '', 'text', 'Required'], ['section', '', 'text', 'Required']], 'Home exit Tailscale policy')
  return ''
}
