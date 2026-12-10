export const hostPinKeys = Object.freeze(['HOST_PINS', 'IOS_HOST_PINS', 'CLASH_HOST_PINS'])

// Keep legacy configurations readable. The shared setting takes precedence
// after migration, even when it is explicitly empty.
export function readHostPins(vars) {
  const keys = Object.hasOwn(vars ?? {}, 'HOST_PINS') ? ['HOST_PINS'] : hostPinKeys.slice(1)
  const values = keys.filter(key => Object.hasOwn(vars ?? {}, key)).map(key => vars[key])
  const lines = []
  const entries = []
  const names = new Map()
  let error = values.some(value => typeof value !== 'string') ? 'Host pins must be text.' : ''
  for (const raw of values.filter(value => typeof value === 'string').flatMap(value => value.split(/\r?\n/))) {
    const line = raw.trim()
    if (!line) continue
    const lineNumber = lines.length + 1
    if (/^[#;]/.test(line)) {
      lines.push(line)
      continue
    }
    const pin = /^([^\s=,]+)\s*=\s*([^\s=,]+)(?:\s+[#;].*)?$/.exec(line)
    if (!pin) {
      error ||= `Host pin on line ${lineNumber} must use hostname = address.`
      lines.push(line)
      continue
    }
    const [, host, address] = pin
    const name = host.toLowerCase().replace(/\.$/, '')
    if (names.get(name) === address) continue
    lines.push(line)
    if (names.has(name)) {
      error ||= `Host pin on line ${lineNumber} conflicts with another address for the same hostname.`
      continue
    }
    names.set(name, address)
    entries.push([host, address])
  }
  return { present: values.length > 0, text: lines.join('\n'), entries, error }
}

// Call after validation: on success, persist just the shared variable.
export function normalizeHostPins(config) {
  const pins = readHostPins(config.vars)
  if (!pins.present || pins.error) return config
  if (pins.text === config.vars.HOST_PINS && !hostPinKeys.slice(1).some(key => Object.hasOwn(config.vars, key))) return config
  const vars = { ...config.vars, HOST_PINS: pins.text }
  for (const key of hostPinKeys.slice(1)) delete vars[key]
  return { ...config, vars }
}
