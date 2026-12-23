// Publieke testsleutel van KVK (developers.kvk.nl). Geeft alleen testbedrijven terug.
const TEST_BASE_URL = 'https://api.kvk.nl/test/api'
const TEST_API_KEY = 'l7xx1f2691f2520d487b902f4e0b57a0b197'
const PROD_BASE_URL = 'https://api.kvk.nl/api'

export const isKvkTestMode = () =>
  (process.env.KVK_ENV ?? 'test').trim().toLowerCase() !== 'prod'

export const getKvkBaseUrl = () =>
  (
    process.env.KVK_BASE_URL?.trim() ||
    (isKvkTestMode() ? TEST_BASE_URL : PROD_BASE_URL)
  ).replace(/\/+$/, '')

export const getKvkApiKey = () =>
  isKvkTestMode() ? TEST_API_KEY : (process.env.KVK_API_KEY?.trim() ?? '')
