import { useState } from 'react'
import { Building2 } from 'lucide-react'
import type { ConnectionDraft as Draft } from '../models/connection'
import { address } from '../utils/dossier'
import {
  billingAddress,
  canShareCompany,
  prepareCompanyFill,
} from '../utils/companyFill'
import { isValidIban } from '../utils/validation'

type Props = {
  items: Draft[]
  chosen: Draft[]
  busy: boolean
  apply: (before: Draft[], after: Draft[]) => void
}
export function CompanyFill({ items, chosen, busy, apply }: Props) {
  const [open, setOpen] = useState(false)
  const [id, setId] = useState('')
  const [bank, setBank] = useState(false)
  const [invoice, setInvoice] = useState(false)
  const sources = items.filter(canShareCompany)
  const source = sources.find((item) => item.id === id)
  const billing = source && billingAddress(source)
  const changes = source && prepareCompanyFill(chosen, source, bank, invoice)
  return (
    <div className="w-full min-w-0">
      <button
        className="textlink"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Building2 size={17} /> Bedrijfsgegevens aanvullen
      </button>
      {open && (
        <div className="mt-3 grid gap-3 min-w-0">
          {!sources.length ? (
            <p>
              Vul eerst bij één aansluiting de tenaamstelling en het KVK-nummer
              in.
            </p>
          ) : (
            <>
              <label className="grid gap-1 min-w-0 text-sm font-bold">
                Van welke aansluiting?
                <select
                  className="field min-w-0"
                  value={id}
                  onChange={(e) => {
                    setId(e.target.value)
                    setBank(false)
                    setInvoice(false)
                  }}
                >
                  <option value="">Kies een voorbeeld uit je dossier</option>
                  {sources.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.tenaamstelling} · {c.kvkNumber} · {address(c)} ·{' '}
                      {c.product} {c.eanCode?.slice(-4)}
                    </option>
                  ))}
                </select>
              </label>
              <p>
                Alleen lege velden voor bedrijf, contact en ondertekening worden
                aangevuld. Controleer of alle geselecteerde panden bij dit
                bedrijf horen.
              </p>
              {source && changes && (
                <>
                  {isValidIban(source.iban) && (
                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={bank}
                        onChange={(e) => setBank(e.target.checked)}
                      />
                      Ook leeg IBAN invullen (eindigt op{' '}
                      {source.iban?.slice(-4)})
                    </label>
                  )}
                  {billing && (
                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={invoice}
                        onChange={(e) => setInvoice(e.target.checked)}
                      />
                      Gebruik {billing.invoiceStreet}{' '}
                      {billing.invoiceHouseNumber}{' '}
                      {billing.invoiceHouseNumberAddition},{' '}
                      {billing.invoiceCity} als factuuradres waar nog geen apart
                      factuuradres staat.
                    </label>
                  )}
                  {!!changes.conflicts && (
                    <p className="font-bold">
                      {changes.conflicts} overgeslagen wegens afwijkende
                      bedrijfsgegevens.
                    </p>
                  )}
                  {changes.after.length ? (
                    <div>
                      <button
                        disabled={busy}
                        className="btn-primary"
                        onClick={() => apply(changes.before, changes.after)}
                      >
                        {changes.after.length}{' '}
                        {changes.after.length === 1
                          ? 'aansluiting'
                          : 'aansluitingen'}{' '}
                        aanvullen
                      </button>
                    </div>
                  ) : (
                    <p>Er zijn geen lege velden om aan te vullen.</p>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
