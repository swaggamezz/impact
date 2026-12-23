import { quantity } from './energy'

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

const MONTHS = ['jan', 'feb', 'maa', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']

/** Maakt van een Nederlandse datum of Excel-datumgetal JJJJ-MM-DD. Onleesbaar blijft staan. */
export const normalizeDate = (value: string) => {
  const trimmed = value.trim()
  if (!trimmed) return ''
  const build = (year: number, month: number, day: number) => {
    const date = new Date(Date.UTC(year, month - 1, day))
    const valid = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    return valid ? date.toISOString().slice(0, 10) : trimmed
  }
  if (/^\d{5}([.,]\d+)?$/.test(trimmed)) {
    return new Date(Math.floor(Number(trimmed.replace(',', '.')) - 25569) * 86_400_000).toISOString().slice(0, 10)
  }
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:$|[T\s])/.exec(trimmed)
  if (iso) return build(Number(iso[1]), Number(iso[2]), Number(iso[3]))
  const dutch = /^(\d{1,2})[-/.\s](\d{1,2}|[a-z]+\.?)[-/.\s](\d{4}|\d{2})(?:$|\s)/i.exec(trimmed)
  if (!dutch) return trimmed
  const name = dutch[2].toLowerCase().replace('mrt', 'maa').slice(0, 3)
  const month = /^\d/.test(name) ? Number(dutch[2]) : MONTHS.indexOf(name) + 1
  const year = Number(dutch[3])
  return build(year < 100 ? 2000 + year : year, month, Number(dutch[1]))
}

/** "8.412 kWh" wordt "8412" en "1,5 MWh" wordt "1500": alleen het getal, in kWh, m³ of GJ. */
export const normalizeUsage = (value: string) => {
  const trimmed = value.trim()
  const match = /^([\d.,\s]+?)\s*(kwh|mwh|n?m3|n?m³|gj)?(?:\s*(?:per jaar|\/\s*jaar|p\/j))?$/i.exec(trimmed)
  if (!match) return trimmed
  const number = quantity(match[1])
  if (number === null) return trimmed
  const factor = match[2]?.toLowerCase() === 'mwh' ? 1000 : 1
  return String(Math.round(number * factor * 1000) / 1000).replace('.', ',')
}
