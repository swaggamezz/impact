const GRID_OPERATORS = [
  'Liander', 'Enexis', 'Stedin', 'TenneT', 'Coteq', 'Rendo', 'Westland Infra', 'Endinet',
] as const

export const normalizePostcode = (value: string) => {
  const trimmed = value.trim().toUpperCase()
  const compact = trimmed.replace(/\s+/g, '')
  return /^\d{4}[A-Z]{2}$/.test(compact) ? `${compact.slice(0, 4)} ${compact.slice(4)}` : trimmed
}

/** "Enexis Netbeheer B.V." wordt "Enexis"; onbekende namen blijven staan. */
export const normalizeGridOperator = (value: string) => {
  const trimmed = value.trim()
  if (!trimmed || /^(onbekend|unknown|n\.?v\.?t\.?)$/i.test(trimmed)) return ''
  if (/^overige?$/i.test(trimmed)) return 'Overig'
  const compact = trimmed.toLowerCase().replace(/[^a-z0-9]/g, '')
  return (
    GRID_OPERATORS.find((option) => compact.includes(option.toLowerCase().replace(/[^a-z0-9]/g, ''))) ??
    trimmed
  )
}
