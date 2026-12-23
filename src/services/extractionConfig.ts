/** Standaard leest de AI documenten; localOCR werkt zonder server maar veel minder goed. */
export const isAiEnabled = () => import.meta.env.VITE_EXTRACT_PROVIDER !== 'localOCR'
