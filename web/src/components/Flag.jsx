import 'flag-icons/css/flag-icons.min.css'
import { flagClass } from '../lib/flag.js'

export function Flag({ geo }) {
  const className = flagClass(geo?.countryCode)
  if (!className) return null
  return (
    <span className={className} role="img" aria-label={geo.country || geo.countryCode} />
  )
}
