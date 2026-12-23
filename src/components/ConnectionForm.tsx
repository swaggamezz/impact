import { unitFor } from '../utils/energy'
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import {
  CONNECTION_PRODUCTS,
  COMPANY_ACTIVE_OPTIONS,
  MARKET_SEGMENTS,
  REQUIRED_FIELDS,
  TELEMETRY_CODE_UNKNOWN,
  TELEMETRY_OPTIONS,
  type ConnectionDraft,
} from '../models/connection'
import {
  extractHouseNumber,
  isValidNlPostcode,
  lookupAddress,
  normalizePostcode,
} from '../services/addressLookupService'
import {
  getFieldConfidence,
  validateConnectionWarnings,
  type ConnectionValidationErrors,
} from '../utils/validation'
import { KvkLookupWizard } from './KvkLookupWizard'
import { FormField } from './FormField'
import { buildKvkPatch } from '../services/kvkMapping'
import type { KvkProfile, KvkSignatory } from '../types/kvk'

interface ConnectionFormProps {
  value: ConnectionDraft
  errors?: ConnectionValidationErrors
  showErrors?: boolean
  onChange: (field: keyof ConnectionDraft, value: string | boolean) => void
}

const required = new Set(REQUIRED_FIELDS)
const GRID_OPERATORS = [
  'Liander',
  'Enexis',
  'Stedin',
  'TenneT',
  'Coteq',
  'Rendo',
  'Westland Infra',
  'Endinet',
  'Overig',
] as const
const GRID_OPERATOR_OTHER_VALUE = '__other__'
type LookupStatus = 'idle' | 'loading' | 'success' | 'notfound' | 'error'

const COMPANY_ACTIVE_LABELS: Record<string, string> = {
  active: 'Actief',
  inactive: 'Niet actief',
  unknown: 'Onbekend',
}

const inputClassName = (hasError?: boolean) =>
  `w-full rounded-xl border px-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-200 ${
    hasError ? 'border-red-400 bg-red-50' : 'border-slate-200 bg-white'
  }`

export const ConnectionForm = ({
  value,
  errors,
  showErrors,
  onChange,
}: ConnectionFormProps) => {
  const [lookupStatus, setLookupStatus] = useState<LookupStatus>('idle')
  const [gridOperatorCustomDraft, setGridOperatorCustomDraft] = useState('')
  const latestChange = useRef(onChange)
  const latestValuesRef = useRef(value)
  const lookupTimerRef = useRef<number | undefined>(undefined)
  const abortRef = useRef<AbortController | null>(null)
  const warnings = useMemo(() => validateConnectionWarnings(value), [value])

  const getError = (field: keyof ConnectionDraft) => {
    const error = errors?.[field]
    if (showErrors) return error
    if (
      (field === 'eanCode' ||
        field === 'deliveryPostcode' ||
        field === 'kvkNumber' ||
        field === 'telemetryCode' ||
        field === 'iban') &&
      value[field] &&
      error
    ) {
      return error
    }
    return undefined
  }
  const getWarning = (field: keyof ConnectionDraft) => warnings[field]
  const getConfidence = (field: keyof ConnectionDraft) =>
    getFieldConfidence(value, field, errors)

  useEffect(() => {
    latestValuesRef.current = value
    latestChange.current = onChange
  }, [value, onChange])

  useEffect(() => {
    const rawPostcode = value.deliveryPostcode?.trim() ?? ''
    const rawHouseNumber = value.deliveryHouseNumber?.trim() ?? ''
    const normalizedPostcode = normalizePostcode(rawPostcode)
    const numericHouseNumber = extractHouseNumber(rawHouseNumber)

    if (
      latestValuesRef.current.deliveryStreet &&
      latestValuesRef.current.deliveryCity
    )
      return
    if (!isValidNlPostcode(normalizedPostcode) || !numericHouseNumber) {
      return
    }

    if (lookupTimerRef.current) {
      window.clearTimeout(lookupTimerRef.current)
    }
    abortRef.current?.abort()

    lookupTimerRef.current = window.setTimeout(async () => {
      const controller = new AbortController()
      abortRef.current = controller
      setLookupStatus('loading')
      try {
        const result = await lookupAddress(
          normalizedPostcode,
          numericHouseNumber,
          controller.signal,
        )

        if (!result) {
          setLookupStatus('notfound')
          return
        }

        const latest = latestValuesRef.current
        const latestPostcode = normalizePostcode(latest.deliveryPostcode ?? '')
        const latestHouseNumber = extractHouseNumber(
          latest.deliveryHouseNumber ?? '',
        )

        if (
          latestPostcode !== normalizedPostcode ||
          latestHouseNumber !== numericHouseNumber
        ) {
          return
        }

        if (!latest.deliveryStreet || latest.deliveryStreet.trim() === '') {
          latestChange.current('deliveryStreet', result.street)
        }
        if (!latest.deliveryCity || latest.deliveryCity.trim() === '') {
          latestChange.current('deliveryCity', result.city)
        }

        setLookupStatus('success')
      } catch (error) {
        if ((error as DOMException).name === 'AbortError') return
        setLookupStatus('error')
      }
    }, 450)

    return () => {
      if (lookupTimerRef.current) {
        window.clearTimeout(lookupTimerRef.current)
      }
      abortRef.current?.abort()
    }
  }, [value.deliveryPostcode, value.deliveryHouseNumber])

  const normalizedGridOperator = (value.gridOperator ?? '').trim()
  const isStandardGridOperator = GRID_OPERATORS.includes(
    normalizedGridOperator as (typeof GRID_OPERATORS)[number],
  )
  const isOtherGridOperator = normalizedGridOperator === 'Anders'
  const hasCustomGridOperator =
    !!normalizedGridOperator && !isStandardGridOperator && !isOtherGridOperator
  const gridOperatorSelectValue = isStandardGridOperator
    ? normalizedGridOperator
    : hasCustomGridOperator || isOtherGridOperator
      ? GRID_OPERATOR_OTHER_VALUE
      : ''
  const showCustomGridOperator =
    gridOperatorSelectValue === GRID_OPERATOR_OTHER_VALUE
  const customGridOperator = hasCustomGridOperator
    ? value.gridOperator
    : gridOperatorCustomDraft

  const handleGridOperatorSelect = (event: ChangeEvent<HTMLSelectElement>) => {
    const selected = event.target.value
    if (selected === '') {
      onChange('gridOperator', '')
      return
    }
    if (selected === GRID_OPERATOR_OTHER_VALUE) {
      const nextCustom = (gridOperatorCustomDraft || '').trim()
      onChange('gridOperator', nextCustom || 'Anders')
      return
    }
    onChange('gridOperator', selected)
  }

  const handleGridOperatorCustomInput = (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const next = event.target.value
    setGridOperatorCustomDraft(next)
    const trimmed = next.trim()
    onChange('gridOperator', trimmed ? next : 'Anders')
  }

  const lookupMessage =
    !isValidNlPostcode(value.deliveryPostcode ?? '') ||
    !value.deliveryHouseNumber
      ? ''
      : lookupStatus === 'loading'
        ? 'Adres ophalen op basis van postcode en huisnummer...'
        : lookupStatus === 'success'
          ? 'Adres gevonden en aangevuld waar mogelijk.'
          : lookupStatus === 'notfound'
            ? 'Geen adres gevonden. Controleer postcode en huisnummer.'
            : lookupStatus === 'error'
              ? 'Adres ophalen mislukt. Vul het adres handmatig in.'
              : ''

  const lookupTone =
    lookupStatus === 'success'
      ? 'text-emerald-600'
      : lookupStatus === 'notfound' || lookupStatus === 'error'
        ? 'text-amber-700'
        : 'text-slate-500'

  const invoiceSameAsDelivery = value.invoiceSameAsDelivery !== false

  const applyKvkProfile = (profile: KvkProfile, signatory?: KvkSignatory) => {
    const patch = buildKvkPatch(profile, signatory)
    const fields = Object.entries(patch) as Array<
      [keyof ConnectionDraft, string | boolean | undefined]
    >
    for (const [field, fieldValue] of fields) {
      if (fieldValue !== undefined && fieldValue !== value[field]) {
        onChange(field, fieldValue)
      }
    }
  }

  return (
    <div className="space-y-5 intake">
      <section className="panel">
        <h2 className="text-lg font-semibold">Aansluiting</h2>
        <p className="mt-1 text-sm text-slate-600">
          Velden met een sterretje zijn verplicht.
        </p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <FormField
            label="EAN-code"
            htmlFor="eanCode"
            required={required.has('eanCode')}
            error={getError('eanCode')}
            warning={getWarning('eanCode')}
            confidence={getConfidence('eanCode')}
            helpText="EAN-code: 18-cijferige code die een aansluiting identificeert; voor elk energietype heeft u een aparte EAN. Bron: energuide.be."
          >
            <input
              id="eanCode"
              name="eanCode"
              value={value.eanCode ?? ''}
              onChange={(event) => onChange('eanCode', event.target.value)}
              placeholder="123456789012345678"
              inputMode="numeric"
              className={inputClassName(!!getError('eanCode'))}
            />
          </FormField>

          <FormField
            label="Product"
            htmlFor="product"
            required={required.has('product')}
            error={getError('product')}
            warning={getWarning('product')}
            confidence={getConfidence('product')}
            helpText="Product: kies Elektra, Gas, Water, Warmte of tijdelijk Onbekend."
          >
            <select
              id="product"
              name="product"
              value={value.product ?? ''}
              onChange={(event) => onChange('product', event.target.value)}
              className={inputClassName(!!getError('product'))}
            >
              <option value="">Selecteer product</option>
              {CONNECTION_PRODUCTS.map((product) => (
                <option key={product} value={product}>
                  {product}
                </option>
              ))}
            </select>
          </FormField>

          <FormField
            label="Telemetriecode / Meetcode"
            htmlFor="telemetryCode"
            required={required.has('telemetryCode')}
            error={getError('telemetryCode')}
            warning={getWarning('telemetryCode')}
            confidence={getConfidence('telemetryCode')}
            helpText="Zoals op factuur/meetrapport. Gebruik ONBEKEND als je dit nu niet weet."
          >
            <div className="space-y-2">
              <input
                id="telemetryCode"
                name="telemetryCode"
                value={value.telemetryCode ?? ''}
                onChange={(event) =>
                  onChange('telemetryCode', event.target.value.toUpperCase())
                }
                placeholder="Bijv. E17A..."
                className={inputClassName(!!getError('telemetryCode'))}
              />
              <button
                type="button"
                onClick={() =>
                  onChange('telemetryCode', TELEMETRY_CODE_UNKNOWN)
                }
                className="rounded-full border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-700 transition hover:border-slate-300"
              >
                Ik weet dit niet
              </button>
            </div>
          </FormField>

          <FormField
            label="Telemetrie type (optioneel)"
            htmlFor="telemetryType"
            error={getError('telemetryType')}
            warning={getWarning('telemetryType')}
            confidence={getConfidence('telemetryType')}
          >
            <select
              id="telemetryType"
              name="telemetryType"
              value={value.telemetryType ?? ''}
              onChange={(event) =>
                onChange('telemetryType', event.target.value)
              }
              className={inputClassName(!!getError('telemetryType'))}
            >
              <option value="">Selecteer telemetrie type</option>
              {TELEMETRY_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </FormField>

          <FormField
            label="Marktsegment"
            htmlFor="marketSegment"
            required={required.has('marketSegment')}
            error={getError('marketSegment')}
            warning={getWarning('marketSegment')}
            confidence={getConfidence('marketSegment')}
            helpText="Marktsegment: KV = kleinverbruik (<= 3x80 A / < 40 m3/h), GV = grootverbruik. Onbekend kan tijdelijk, maar controleer dit later."
          >
            <select
              id="marketSegment"
              name="marketSegment"
              value={value.marketSegment ?? ''}
              onChange={(event) =>
                onChange('marketSegment', event.target.value)
              }
              className={inputClassName(!!getError('marketSegment'))}
            >
              <option value="">Selecteer segment</option>
              {MARKET_SEGMENTS.map((segment) => (
                <option key={segment} value={segment}>
                  {segment}
                </option>
              ))}
            </select>
          </FormField>
        </div>
      </section>
      <section className="panel">
        <h3 className="text-base font-semibold">Leveringsadres (verplicht)</h3>
        <p className="mt-1 text-sm text-slate-600">
          Begin met postcode en huisnummer. Straat en plaats vullen we waar
          mogelijk aan.
        </p>
        {value.addressWarning && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {value.addressWarning}
          </div>
        )}
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <FormField
            label="Postcode"
            htmlFor="deliveryPostcode"
            required={required.has('deliveryPostcode')}
            error={getError('deliveryPostcode')}
            warning={getWarning('deliveryPostcode')}
            confidence={getConfidence('deliveryPostcode')}
          >
            <input
              id="deliveryPostcode"
              name="deliveryPostcode"
              value={value.deliveryPostcode ?? ''}
              onChange={(event) =>
                onChange('deliveryPostcode', event.target.value)
              }
              placeholder="1234 AB"
              className={inputClassName(!!getError('deliveryPostcode'))}
            />
          </FormField>

          <FormField
            label="Huisnummer"
            htmlFor="deliveryHouseNumber"
            required={required.has('deliveryHouseNumber')}
            error={getError('deliveryHouseNumber')}
            warning={getWarning('deliveryHouseNumber')}
            confidence={getConfidence('deliveryHouseNumber')}
          >
            <input
              id="deliveryHouseNumber"
              name="deliveryHouseNumber"
              value={value.deliveryHouseNumber ?? ''}
              onChange={(event) =>
                onChange('deliveryHouseNumber', event.target.value)
              }
              placeholder="123"
              inputMode="numeric"
              className={inputClassName(!!getError('deliveryHouseNumber'))}
            />
          </FormField>

          <FormField
            label="Toevoeging"
            htmlFor="deliveryHouseNumberAddition"
            error={getError('deliveryHouseNumberAddition')}
            warning={getWarning('deliveryHouseNumberAddition')}
            confidence={getConfidence('deliveryHouseNumberAddition')}
          >
            <input
              id="deliveryHouseNumberAddition"
              name="deliveryHouseNumberAddition"
              value={value.deliveryHouseNumberAddition ?? ''}
              onChange={(event) =>
                onChange('deliveryHouseNumberAddition', event.target.value)
              }
              placeholder="A / bis"
              className={inputClassName(
                !!getError('deliveryHouseNumberAddition'),
              )}
            />
          </FormField>

          <FormField
            label="Straat"
            htmlFor="deliveryStreet"
            required={required.has('deliveryStreet')}
            error={getError('deliveryStreet')}
            warning={getWarning('deliveryStreet')}
            confidence={getConfidence('deliveryStreet')}
          >
            <input
              id="deliveryStreet"
              name="deliveryStreet"
              value={value.deliveryStreet ?? ''}
              onChange={(event) =>
                onChange('deliveryStreet', event.target.value)
              }
              placeholder="Straatnaam"
              className={inputClassName(!!getError('deliveryStreet'))}
            />
          </FormField>

          <FormField
            label="Plaats"
            htmlFor="deliveryCity"
            required={required.has('deliveryCity')}
            error={getError('deliveryCity')}
            warning={getWarning('deliveryCity')}
            confidence={getConfidence('deliveryCity')}
          >
            <input
              id="deliveryCity"
              name="deliveryCity"
              value={value.deliveryCity ?? ''}
              onChange={(event) => onChange('deliveryCity', event.target.value)}
              className={inputClassName(!!getError('deliveryCity'))}
            />
          </FormField>
        </div>
        {lookupMessage && (
          <p className={`mt-3 text-xs ${lookupTone}`}>{lookupMessage}</p>
        )}
      </section>
      <section className="panel">
        <h2>Afsluiter</h2>
        <p className="mb-4 mt-1 text-sm">
          Het bedrijf dat het contract afsluit. KVK vult het factuuradres in en
          laat de leveringslocatie staan.
        </p>
        <KvkLookupWizard onApply={applyKvkProfile} />
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {' '}
          <FormField
            label="Tenaamstelling"
            htmlFor="tenaamstelling"
            required={required.has('tenaamstelling')}
            error={getError('tenaamstelling')}
            warning={getWarning('tenaamstelling')}
            confidence={getConfidence('tenaamstelling')}
          >
            <input
              id="tenaamstelling"
              name="tenaamstelling"
              value={value.tenaamstelling ?? ''}
              onChange={(event) =>
                onChange('tenaamstelling', event.target.value)
              }
              placeholder="Naam op contract/factuur"
              className={inputClassName(!!getError('tenaamstelling'))}
            />
          </FormField>
          <FormField
            label="KvK-nummer"
            htmlFor="kvkNumber"
            required={required.has('kvkNumber')}
            error={getError('kvkNumber')}
            warning={getWarning('kvkNumber')}
            confidence={getConfidence('kvkNumber')}
            helpText="KvK is 8 cijfers (NL)."
          >
            <input
              id="kvkNumber"
              name="kvkNumber"
              value={value.kvkNumber ?? ''}
              onChange={(event) => onChange('kvkNumber', event.target.value)}
              placeholder="12345678"
              inputMode="numeric"
              className={inputClassName(!!getError('kvkNumber'))}
            />
          </FormField>
          <FormField
            label="Rechtsvorm"
            htmlFor="legalForm"
            error={getError('legalForm')}
            warning={getWarning('legalForm')}
            confidence={getConfidence('legalForm')}
          >
            <input
              id="legalForm"
              name="legalForm"
              value={value.legalForm ?? ''}
              onChange={(event) => onChange('legalForm', event.target.value)}
              placeholder="Bijv. BV, VOF, Stichting"
              className={inputClassName(!!getError('legalForm'))}
            />
          </FormField>
          <FormField
            label="Status bedrijf"
            htmlFor="companyActive"
            error={getError('companyActive')}
            warning={getWarning('companyActive')}
            confidence={getConfidence('companyActive')}
          >
            <select
              id="companyActive"
              name="companyActive"
              value={value.companyActive ?? 'unknown'}
              onChange={(event) =>
                onChange('companyActive', event.target.value)
              }
              className={inputClassName(!!getError('companyActive'))}
            >
              {COMPANY_ACTIVE_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {COMPANY_ACTIVE_LABELS[option] ?? option}
                </option>
              ))}
            </select>
          </FormField>
          <FormField
            label="IBAN"
            htmlFor="iban"
            required={required.has('iban')}
            error={getError('iban')}
            warning={getWarning('iban')}
            confidence={getConfidence('iban')}
            helpText="Vul het IBAN in zoals op factuur of contract."
          >
            <input
              id="iban"
              name="iban"
              value={value.iban ?? ''}
              onChange={(event) =>
                onChange('iban', event.target.value.toUpperCase())
              }
              placeholder="NL00BANK0123456789"
              className={inputClassName(!!getError('iban'))}
            />
          </FormField>
          <FormField
            label="Tekenbevoegde volgens KvK"
            htmlFor="authorizedSignatory"
            required={required.has('authorizedSignatory')}
            error={getError('authorizedSignatory')}
            warning={getWarning('authorizedSignatory')}
            confidence={getConfidence('authorizedSignatory')}
          >
            <input
              id="authorizedSignatory"
              name="authorizedSignatory"
              value={value.authorizedSignatory ?? ''}
              onChange={(event) =>
                onChange('authorizedSignatory', event.target.value)
              }
              placeholder="Naam tekenbevoegde"
              className={inputClassName(!!getError('authorizedSignatory'))}
            />
          </FormField>
          <FormField
            label="Rol tekenbevoegde"
            htmlFor="authorizedSignatoryRole"
            error={getError('authorizedSignatoryRole')}
            warning={getWarning('authorizedSignatoryRole')}
            confidence={getConfidence('authorizedSignatoryRole')}
          >
            <input
              id="authorizedSignatoryRole"
              name="authorizedSignatoryRole"
              value={value.authorizedSignatoryRole ?? ''}
              onChange={(event) =>
                onChange('authorizedSignatoryRole', event.target.value)
              }
              placeholder="Bijv. directeur, procuratiehouder"
              className={inputClassName(!!getError('authorizedSignatoryRole'))}
            />
          </FormField>
          <details
            key={value.id}
            className="sm:col-span-2"
            open={Boolean(
              value.contactEmail ||
                value.contactPhone ||
                value.website ||
                value.invoiceEmail ||
                value.vatNumber,
            )}
          >
            <summary className="cursor-pointer text-sm font-bold text-teal-800 py-3">
              Contact en facturatie (optioneel)
            </summary>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Contact e-mail"
                htmlFor="contactEmail"
                error={getError('contactEmail')}
                warning={getWarning('contactEmail')}
                confidence={getConfidence('contactEmail')}
              >
                <input
                  id="contactEmail"
                  name="contactEmail"
                  type="email"
                  value={value.contactEmail ?? ''}
                  onChange={(event) =>
                    onChange('contactEmail', event.target.value)
                  }
                  placeholder="info@bedrijf.nl"
                  className={inputClassName(!!getError('contactEmail'))}
                />
              </FormField>
              <FormField
                label="Contact telefoon"
                htmlFor="contactPhone"
                error={getError('contactPhone')}
                warning={getWarning('contactPhone')}
                confidence={getConfidence('contactPhone')}
              >
                <input
                  id="contactPhone"
                  name="contactPhone"
                  type="tel"
                  value={value.contactPhone ?? ''}
                  onChange={(event) =>
                    onChange('contactPhone', event.target.value)
                  }
                  placeholder="020-1234567"
                  className={inputClassName(!!getError('contactPhone'))}
                />
              </FormField>
              <FormField
                label="Website"
                htmlFor="website"
                error={getError('website')}
                warning={getWarning('website')}
                confidence={getConfidence('website')}
              >
                <input
                  id="website"
                  name="website"
                  value={value.website ?? ''}
                  onChange={(event) => onChange('website', event.target.value)}
                  placeholder="www.bedrijf.nl"
                  className={inputClassName(!!getError('website'))}
                />
              </FormField>
              <div className="sm:col-span-2 pt-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Facturatie
                </p>
              </div>
              <FormField
                label="Factuur e-mail"
                htmlFor="invoiceEmail"
                error={getError('invoiceEmail')}
                warning={getWarning('invoiceEmail')}
                confidence={getConfidence('invoiceEmail')}
              >
                <input
                  id="invoiceEmail"
                  name="invoiceEmail"
                  type="email"
                  value={value.invoiceEmail ?? ''}
                  onChange={(event) =>
                    onChange('invoiceEmail', event.target.value)
                  }
                  placeholder="facturen@bedrijf.nl"
                  className={inputClassName(!!getError('invoiceEmail'))}
                />
              </FormField>
              <FormField
                label="BTW-nummer"
                htmlFor="vatNumber"
                error={getError('vatNumber')}
                warning={getWarning('vatNumber')}
                confidence={getConfidence('vatNumber')}
              >
                <input
                  id="vatNumber"
                  name="vatNumber"
                  value={value.vatNumber ?? ''}
                  onChange={(event) =>
                    onChange('vatNumber', event.target.value)
                  }
                  placeholder="NL123456789B01"
                  className={inputClassName(!!getError('vatNumber'))}
                />
              </FormField>
            </div>
          </details>
        </div>
      </section>
      <section className="panel">
        <h3 className="text-base font-semibold">Factuuradres (optioneel)</h3>
        <p className="mt-1 text-sm text-slate-600">
          Vink uit als het factuuradres afwijkt van het leveringsadres.
        </p>
        <div className="mt-4">
          <label className="flex items-center gap-3 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={invoiceSameAsDelivery}
              onChange={(event) =>
                onChange('invoiceSameAsDelivery', event.target.checked)
              }
            />
            Factuuradres is hetzelfde als leveringsadres
          </label>
        </div>

        {!invoiceSameAsDelivery && (
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <FormField
              label="Postcode"
              htmlFor="invoicePostcode"
              required
              error={getError('invoicePostcode')}
              warning={getWarning('invoicePostcode')}
              confidence={getConfidence('invoicePostcode')}
            >
              <input
                id="invoicePostcode"
                name="invoicePostcode"
                value={value.invoicePostcode ?? ''}
                onChange={(event) =>
                  onChange('invoicePostcode', event.target.value)
                }
                placeholder="1234 AB"
                className={inputClassName(!!getError('invoicePostcode'))}
              />
            </FormField>

            <FormField
              label="Huisnummer"
              htmlFor="invoiceHouseNumber"
              required
              error={getError('invoiceHouseNumber')}
              warning={getWarning('invoiceHouseNumber')}
              confidence={getConfidence('invoiceHouseNumber')}
            >
              <input
                id="invoiceHouseNumber"
                name="invoiceHouseNumber"
                value={value.invoiceHouseNumber ?? ''}
                onChange={(event) =>
                  onChange('invoiceHouseNumber', event.target.value)
                }
                placeholder="123"
                inputMode="numeric"
                className={inputClassName(!!getError('invoiceHouseNumber'))}
              />
            </FormField>

            <FormField
              label="Toevoeging"
              htmlFor="invoiceHouseNumberAddition"
              error={getError('invoiceHouseNumberAddition')}
              warning={getWarning('invoiceHouseNumberAddition')}
              confidence={getConfidence('invoiceHouseNumberAddition')}
            >
              <input
                id="invoiceHouseNumberAddition"
                name="invoiceHouseNumberAddition"
                value={value.invoiceHouseNumberAddition ?? ''}
                onChange={(event) =>
                  onChange('invoiceHouseNumberAddition', event.target.value)
                }
                placeholder="A / bis"
                className={inputClassName(
                  !!getError('invoiceHouseNumberAddition'),
                )}
              />
            </FormField>

            <FormField
              label="Straat"
              htmlFor="invoiceStreet"
              required
              error={getError('invoiceStreet')}
              warning={getWarning('invoiceStreet')}
              confidence={getConfidence('invoiceStreet')}
            >
              <input
                id="invoiceStreet"
                name="invoiceStreet"
                value={value.invoiceStreet ?? ''}
                onChange={(event) =>
                  onChange('invoiceStreet', event.target.value)
                }
                placeholder="Straatnaam"
                className={inputClassName(!!getError('invoiceStreet'))}
              />
            </FormField>

            <FormField
              label="Plaats"
              htmlFor="invoiceCity"
              required
              error={getError('invoiceCity')}
              warning={getWarning('invoiceCity')}
              confidence={getConfidence('invoiceCity')}
            >
              <input
                id="invoiceCity"
                name="invoiceCity"
                value={value.invoiceCity ?? ''}
                onChange={(event) =>
                  onChange('invoiceCity', event.target.value)
                }
                className={inputClassName(!!getError('invoiceCity'))}
              />
            </FormField>
          </div>
        )}
      </section>
      <section className="panel">
        <h3 className="text-base font-semibold">
          Aanvullende velden (optioneel)
        </h3>
        <p className="mt-1 text-sm text-slate-600">
          Niet verplicht, maar handig voor een compleet dossier.
        </p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <FormField label="Afdeling" htmlFor="department">
            <input
              id="department"
              name="department"
              value={value.department ?? ''}
              onChange={(event) => onChange('department', event.target.value)}
              placeholder="Facilitair"
              className={inputClassName()}
            />
          </FormField>
          <FormField label="Netbeheerder" htmlFor="gridOperator" warning={getWarning('gridOperator')} confidence={getConfidence('gridOperator')}>
            <select
              id="gridOperator"
              name="gridOperator"
              value={gridOperatorSelectValue}
              onChange={handleGridOperatorSelect}
              className={inputClassName()}
            >
              <option value="">Selecteer netbeheerder</option>
              {GRID_OPERATORS.map((operator) => (
                <option key={operator} value={operator}>
                  {operator}
                </option>
              ))}
              <option value={GRID_OPERATOR_OTHER_VALUE}>
                Anders (zelf invullen)
              </option>
            </select>
          </FormField>
          {showCustomGridOperator && (
            <FormField
              label="Netbeheerder (zelf invullen)"
              htmlFor="gridOperatorCustom"
            >
              <input
                id="gridOperatorCustom"
                name="gridOperatorCustom"
                value={customGridOperator}
                onChange={handleGridOperatorCustomInput}
                placeholder="Vul netbeheerder in"
                className={inputClassName()}
              />
              <p className="text-xs text-slate-500">
                Tip: dit staat op je energiefactuur of netbeheerderfactuur.
              </p>
            </FormField>
          )}
          <FormField label="Leverancier" htmlFor="supplier" warning={getWarning('supplier')} confidence={getConfidence('supplier')}>
            <input
              id="supplier"
              name="supplier"
              value={value.supplier ?? ''}
              onChange={(event) => onChange('supplier', event.target.value)}
              placeholder="Bijv. Vattenfall (optioneel)"
              className={inputClassName()}
            />
          </FormField>
          <FormField label="Meternummer" htmlFor="meterNumber" warning={getWarning('meterNumber')} confidence={getConfidence('meterNumber')}>
            <input
              id="meterNumber"
              name="meterNumber"
              value={value.meterNumber ?? ''}
              onChange={(event) => onChange('meterNumber', event.target.value)}
              placeholder="ABC12345"
              className={inputClassName()}
            />
          </FormField>
          <FormField label="Contractnummer" htmlFor="contractNumber" warning={getWarning('contractNumber')} confidence={getConfidence('contractNumber')}>
            <input
              className={inputClassName()}
              id="contractNumber"
              value={value.contractNumber ?? ''}
              onChange={(e) => onChange('contractNumber', e.target.value)}
            />
          </FormField>
          <FormField
            label="Einddatum contract"
            htmlFor="contractEnd"
            error={getError('contractEnd')}
            warning={getWarning('contractEnd')}
            confidence={getConfidence('contractEnd')}
          >
            <input
              type="date"
              className={inputClassName(!!getError('contractEnd'))}
              id="contractEnd"
              value={value.contractEnd ?? ''}
              onChange={(e) => onChange('contractEnd', e.target.value)}
            />
          </FormField>
          <div className="sm:col-span-2">
            <h3>Jaarverbruik {unitFor(value) && 'in ' + unitFor(value)}</h3>
            <p className="text-sm">
              Vul het totaal in bij één tarief. Heb je twee tarieven? Vul dan
              normaal en laag apart in.
            </p>
          </div>
          {(['annualUsageNormal', 'annualUsageLow'] as const).map((key) => (
            <FormField
              key={key}
              label={
                key === 'annualUsageNormal'
                  ? 'Normaal of totaal'
                  : 'Laag tarief'
              }
              htmlFor={key}
              error={getError(key)}
            warning={getWarning(key)}
            confidence={getConfidence(key)}
            >
              <input
                id={key}
                inputMode="decimal"
                value={value[key] ?? ''}
                onChange={(e) => onChange(key, e.target.value)}
                className={inputClassName(!!getError(key))}
              />
            </FormField>
          ))}
          <FormField label="Status" htmlFor="status">
            <input
              id="status"
              name="status"
              value={value.status ?? ''}
              onChange={(event) => onChange('status', event.target.value)}
              placeholder="In behandeling"
              className={inputClassName()}
            />
          </FormField>
          <FormField label="Notities" htmlFor="notes" className="sm:col-span-2" warning={getWarning('notes')} confidence={getConfidence('notes')}>
            <textarea
              id="notes"
              name="notes"
              value={value.notes ?? ''}
              onChange={(event) => onChange('notes', event.target.value)}
              placeholder="Extra toelichting"
              rows={3}
              className={inputClassName()}
            />
          </FormField>
        </div>
      </section>
    </div>
  )
}
