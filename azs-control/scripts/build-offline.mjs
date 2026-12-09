// Бір HTML файл жинау: PGlite файлдарын сығып ендіреді → dist-offline/AZS-CONTROL.html
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { execSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const dist = join(dirname(createRequire(import.meta.url).resolve('@electric-sql/pglite')), '')
mkdirSync('offline/generated', { recursive: true })
for (const f of ['pglite.wasm', 'pglite.data', 'initdb.wasm']) {
  const gz = gzipSync(readFileSync(join(dist, f)), { level: 9 })
  writeFileSync(`offline/generated/${f}.gz.b64`, gz.toString('base64'))
  console.log(f, '→', (gz.length / 1048576).toFixed(1), 'МБ (сығылған)')
}
execSync('npx vite build -c vite.offline.config.ts', { stdio: 'inherit' })
renameSync('dist-offline/index.html', 'dist-offline/AZS-CONTROL.html')
console.log('Дайын: dist-offline/AZS-CONTROL.html')
