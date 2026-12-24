import { hasValidEanChecksum } from './ean'

export type TextItem = { str: string; transform: number[]; width: number; height: number; hasEOL: boolean }
type Placed = { str: string; along: number; across: number; width: number; height: number; hasEOL: boolean }

/** Rekent gedraaide tekst terug naar "langs de regel" en "tussen de regels". */
const place = ({ str, transform, width, height, hasEOL }: TextItem): Placed => {
  const [a, b, , , x, y] = transform
  const size = Math.hypot(a, b) || 1
  const cos = a / size
  const sin = b / size
  return { str, along: x * cos + y * sin, across: y * cos - x * sin, width, height: height || size, hasEOL }
}

/** In smalle kolommen staat een EAN soms over twee regels. Die plakken we weer aan elkaar. */
const joinSplitEans = (items: Placed[]) => {
  const digits = items.map((item) => item.str.replace(/\s/g, ''))
  items.forEach((item, index) => {
    if (!/^(87|54)\d{4,14}$/.test(digits[index])) return
    const next = items.findIndex((other, position) => {
      if (position === index || !/^\d+$/.test(digits[position])) return false
      const drop = item.across - other.across
      return (
        Math.abs(item.along - other.along) < 4 &&
        drop > 2 &&
        drop < item.height * 2 &&
        digits[index].length + digits[position].length === 18 &&
        hasValidEanChecksum(digits[index] + digits[position])
      )
    })
    if (next < 0) return
    item.str = digits[index] + digits[next]
    items[next].str = ''
    digits[index] = item.str
    digits[next] = ''
  })
}

/** Tekst per regel, zodat cijfers uit andere rijen niet aan elkaar plakken. */
export const layoutText = (source: TextItem[]) => {
  const items = source.map(place)
  joinSplitEans(items)
  let text = ''
  let previousLine: number | null = null
  let previousEnd = items[0]?.along ?? 0
  for (const item of items) {
    if (previousLine !== null && Math.abs(item.across - previousLine) > 2) text += '\n'
    else if (item.along - previousEnd > 12) text += '  '
    else if (item.along - previousEnd > 1) text += ' '
    text += item.str
    if (item.hasEOL) text += '\n'
    previousLine = item.str || item.hasEOL ? item.across : previousLine
    previousEnd = item.along + item.width
  }
  return text
}
