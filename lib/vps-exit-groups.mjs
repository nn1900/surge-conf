// Opt-in exit memberships for otherwise AI-only VPS policies.
export const vpsExtraGroups = ['Google', 'Meta', 'Streaming', 'Apple', 'Finance', 'Crypto', 'Others']

export function vpsExtraGroupsError(groups) {
  if (groups === undefined) return ''
  if (Array.isArray(groups) && groups.every(group => vpsExtraGroups.includes(group))) return ''
  return `extraGroups must be an array containing only: ${vpsExtraGroups.join(', ')}.`
}
