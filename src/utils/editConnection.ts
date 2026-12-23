import type { ConnectionDraft } from '../models/connection'

/** Verwerkt een handmatige wijziging. Wat iemand zelf invult, is niet meer onzeker. */
export const applyFieldChange = (
  connection: ConnectionDraft,
  field: keyof ConnectionDraft,
  value: string | boolean,
): ConnectionDraft => ({
  ...connection,
  [field]:
    typeof value === 'string' && field.toLowerCase().includes('postcode')
      ? value.toUpperCase()
      : value,
  uncertainFields: connection.uncertainFields?.filter((item) => item !== field),
})
