import type { ConnectionDraft as Draft } from '../models/connection'
export const units = {
  Elektra: 'kWh',
  Gas: 'm³',
  Warmte: 'GJ',
  Water: 'm³',
  Onbekend: '',
}
export const unitFor = (c: Draft) => units[c.product || 'Onbekend'] || ''
export const nl = (n: number) =>
  new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 3 }).format(n)
export function quantity(value?: string) {
  const s = value?.trim().replace(/\s/g, '')
  if (!s) return null
  const n = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) ? s.replace(/\./g, '') : s
  if (!/^\d+([.,]\d+)?$/.test(n)) return null
  const result = Number(n.replace(',', '.'))
  return Number.isFinite(result) ? result : null
}
export function annual(c: Draft) {
  const values = [c.annualUsageNormal, c.annualUsageLow]
    .filter((x) => x?.trim())
    .map(quantity)
  return values.length && !values.includes(null)
    ? values.reduce<number>((s, n) => s + (n ?? 0), 0)
    : null
}
export function day(date = new Date()) {
  return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
    .toISOString()
    .slice(0, 10)
}
export function shift(iso: string, days: number) {
  return new Date(Date.parse(iso) + days * 86400000).toISOString().slice(0, 10)
}
export function daysTo(iso?: string, today = day()) {
  if (
    !iso ||
    !/^\d{4}-\d{2}-\d{2}$/.test(iso) ||
    !Number.isFinite(Date.parse(iso)) ||
    shift(iso, 0) !== iso
  )
    return null
  return (Date.parse(iso) - Date.parse(today)) / 86400000
}
export function locationKey(c: Draft) {
  const postcode = c.deliveryPostcode?.replace(/\s/g, '')
  const road = c.deliveryStreet?.trim()
  if (!c.deliveryHouseNumber?.trim() || !postcode || !road)
    return 'incomplete-' + c.id
  return [
    postcode,
    road,
    c.deliveryHouseNumber,
    c.deliveryHouseNumberAddition || '',
  ]
    .map((s) => s.toLowerCase().replace(/\s/g, ''))
    .join('|')
}
export function byLocation(records: Draft[]) {
  const groups = new Map<string, Draft[]>()
  for (const item of records) {
    const key = locationKey(item)
    const group = groups.get(key) ?? []
    group.push(item)
    groups.set(key, group)
  }
  return [...groups.values()]
}
export function agendaFile(records: Draft[], today = day()) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Impact Energy//Contractagenda//NL',
    'CALSCALE:GREGORIAN',
  ]
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '')
  for (const item of records) {
    const days = daysTo(item.contractEnd, today)
    if (days === null || days < 0) continue
    const end = item.contractEnd!
    const date = shift(end, -Math.min(days, 30))
    const escape = (s: string) =>
      s
        .replace(/\\/g, '\\\\')
        .replace(/[\r\n]+/g, ' ')
        .replace(/[,;]/g, '\\$&')
    const location = [
      item.deliveryStreet,
      item.deliveryHouseNumber,
      item.deliveryHouseNumberAddition,
      item.deliveryCity,
    ]
      .filter(Boolean)
      .join(' ')
    lines.push(
      'BEGIN:VEVENT',
      'UID:' + item.id.replace(/[^\w-]/g, '') + '-contract@impact-energy',
      'DTSTAMP:' + stamp,
      'DTSTART;VALUE=DATE:' + date.replaceAll('-', ''),
      'DTEND;VALUE=DATE:' + shift(date, 1).replaceAll('-', ''),
      'SUMMARY:' +
        escape(
          'Contract controleren · ' +
            (item.product || 'Energie') +
            ' · ' +
            location,
        ),
      'DESCRIPTION:' +
        escape(
          'Einddatum ' +
            end.split('-').reverse().join('-') +
            ' · ' +
            (item.supplier || 'Leverancier onbekend') +
            ' · EAN ' +
            (item.eanCode?.slice(-4) || 'onbekend'),
        ),
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')
  const encoder = new TextEncoder()
  return (
    lines
      .map((line) => {
        let part = '',
          folded = ''
        for (const char of line) {
          if (encoder.encode(part + char).length > 75) {
            folded += part + '\r\n '
            part = ''
          }
          part += char
        }
        return folded + part
      })
      .join('\r\n') + '\r\n'
  )
}
