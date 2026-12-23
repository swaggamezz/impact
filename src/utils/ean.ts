/**
 * EAN-codes van energieaansluitingen: 18 cijfers, waarvan het laatste een
 * GS1-controlecijfer is (gewichten 3 en 1, van rechts naar links).
 */
export const hasValidEanChecksum = (value?: string) => {
  const digits = (value ?? '').replace(/\D/g, '')
  if (digits.length !== 18) return false
  let sum = 0
  for (let index = 0; index < 17; index += 1) {
    sum += Number(digits[index]) * (index % 2 === 0 ? 3 : 1)
  }
  return (10 - (sum % 10)) % 10 === Number(digits[17])
}

// Cijfergroepen op één regel, met hooguit één spatie, punt of streepje ertussen.
// Regeleindes tellen bewust niet mee: anders plakt een huisnummer aan de EAN eronder.
const DIGIT_RUN = /\d+(?:[ \u00a0.-]\d+)*/g

/** Vindt EAN-codes in tekst zonder losse cijfers uit de buurt mee te nemen. */
export const findEanCodes = (text: string): string[] => {
  const found = new Set<string>()
  for (const run of text.match(DIGIT_RUN) ?? []) {
    const groups = run.split(/\D/)
    const windows: Array<{ start: number; end: number; digits: string }> = []
    for (let start = 0; start < groups.length; start += 1) {
      let digits = ''
      for (let end = start; end < groups.length && digits.length < 18; end += 1) {
        digits += groups[end]
        if (digits.length === 18) windows.push({ start, end, digits })
      }
    }
    // Overlappende kandidaten: controlecijfer eerst, dan een herkenbaar begin
    // (87 = Nederland, 54 = België), dan zo min mogelijk losse groepjes.
    const score = (window: (typeof windows)[number]) =>
      (hasValidEanChecksum(window.digits) ? 100 : 0) +
      (/^(87|54)/.test(window.digits) ? 50 : 0) -
      (window.end - window.start)
    const taken: typeof windows = []
    for (const candidate of [...windows].sort((a, b) => score(b) - score(a))) {
      if (taken.some((item) => candidate.start <= item.end && candidate.end >= item.start)) continue
      taken.push(candidate)
    }
    taken
      .sort((a, b) => a.start - b.start)
      .forEach((item) => found.add(item.digits))
  }
  return [...found]
}

/** EAN's waarvan we vrijwel zeker weten dat het een energieaansluiting is. */
export const findReliableEanCodes = (text: string) =>
  findEanCodes(text).filter((ean) => /^(87|54)/.test(ean) && hasValidEanChecksum(ean))
