export function flagClass(countryCode) {
  const code = String(countryCode || '').trim().toLowerCase()
  if (!/^[a-z]{2}$/.test(code)) return ''
  return `fi fi-${code}`
}
