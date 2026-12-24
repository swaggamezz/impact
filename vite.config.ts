import { defineConfig, loadEnv, type PluginOption } from 'vite'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { cpSync, createReadStream, existsSync } from 'node:fs'
import { join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import extractFunction from './api/extract'
import dossierFunction from './api/dossier'
import filesFunction from './api/files'
import sessionFunction from './api/session'
import kvkSearchFunction from './api/kvk/search'
import kvkProfileFunction from './api/kvk/profile'

const createDevApiPlugin = (
  route: string,
  handler: (request: Request) => Promise<Response> | Response,
): PluginOption => ({
  name: `dev-api-${route}`,
  configureServer(server) {
    // Lokaal mag de API zonder toegangscode werken; op de server nooit.
    process.env.IMPACT_DEV = '1'
    server.middlewares.use(route, async (req: IncomingMessage, res: ServerResponse) => {
      const method = req.method ?? 'GET'
      const headers = new Headers()
      for (const [key, value] of Object.entries(req.headers)) {
        if (value === undefined) continue
        if (Array.isArray(value)) {
          for (const item of value) {
            headers.append(key, item)
          }
        } else {
          headers.set(key, String(value))
        }
      }

      const chunks: Uint8Array[] = []
      for await (const chunk of req) {
        if (typeof chunk === 'string') {
          chunks.push(Buffer.from(chunk))
        } else {
          chunks.push(chunk)
        }
      }
      const bodyBuffer = Buffer.concat(chunks)
      const requestUrl = `http://${req.headers.host ?? 'localhost:5173'}${
        req.url ?? route
      }`

      try {
        const response = await handler(
          new Request(requestUrl, {
            method,
            headers,
            body:
              method === 'GET' ||
              method === 'HEAD' ||
              bodyBuffer.length === 0
                ? undefined
                : bodyBuffer,
          }),
        )

        res.statusCode = response.status
        response.headers.forEach((value, key) => {
          res.setHeader(key, value)
        })
        if (response.body) {
          for await (const chunk of response.body) res.write(chunk)
        }
        res.end()
      } catch (error) {
        res.statusCode = 500
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        const message =
          error instanceof Error
            ? error.message
            : `Onbekende fout in ${route} middleware`
        res.end(JSON.stringify({ error: message }))
      }
    })
  },
})

/** Zet de hulpbestanden van pdf.js (scan-decoders, lettertypes) op /pdfjs/. */
const pdfjsAssets = (): PluginOption => {
  const root = fileURLToPath(new URL('./node_modules/pdfjs-dist', import.meta.url))
  const folders = ['wasm', 'cmaps', 'standard_fonts']
  let outDir = 'dist'
  let isBuild = false
  return {
    name: 'pdfjs-assets',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir)
      isBuild = config.command === 'build'
    },
    configureServer(server) {
      server.middlewares.use('/pdfjs', (req, res, next) => {
        const path = normalize((req.url ?? '').split('?')[0]).replace(/^[/\\]+/, '')
        const file = join(root, path)
        const allowed = folders.some((folder) => path.startsWith(`${folder}/`))
        if (!allowed || !existsSync(file)) return next()
        if (file.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm')
        createReadStream(file).pipe(res)
      })
    },
    closeBundle() {
      // Vitest roept dit ook aan, zonder dat er iets gebouwd wordt.
      if (!isBuild) return
      for (const folder of folders) {
        cpSync(join(root, folder), join(outDir, 'pdfjs', folder), { recursive: true })
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  Object.assign(process.env, env)

  return {
    plugins: [
      react(),
      pdfjsAssets(),
      createDevApiPlugin('/api/extract', extractFunction.fetch),
      createDevApiPlugin('/api/dossier', dossierFunction.fetch),
      createDevApiPlugin('/api/files', filesFunction.fetch),
      createDevApiPlugin('/api/session', sessionFunction.fetch),
      createDevApiPlugin('/api/kvk/search', kvkSearchFunction.fetch),
      createDevApiPlugin('/api/kvk/profile', kvkProfileFunction.fetch),
    ],
    build: {
      chunkSizeWarningLimit: 1500,
    },
  }
})
