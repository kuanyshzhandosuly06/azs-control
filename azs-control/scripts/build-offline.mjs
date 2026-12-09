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

// PWA пакеті (https хостингке жүктеу үшін): dist-pwa/
import { copyFileSync, rmSync } from 'node:fs'
rmSync('dist-pwa', { recursive: true, force: true }); mkdirSync('dist-pwa', { recursive: true })
copyFileSync('dist-offline/AZS-CONTROL.html', 'dist-pwa/index.html')
for (const f of ['manifest.webmanifest', 'sw.js']) copyFileSync(`offline/pwa/${f}`, `dist-pwa/${f}`)
const { chromium } = createRequire(import.meta.url)('playwright')
const br = await chromium.launch(); const pg = await br.newPage()
const svg = readFileSync('offline/pwa/icon.svg', 'utf8')
for (const n of [192, 512]) {
  await pg.setViewportSize({ width: n, height: n })
  await pg.setContent(`<body style="margin:0"><div style="width:${n}px;height:${n}px">${svg.replace('width="512" height="512"', `width="${n}" height="${n}"`)}</div></body>`)
  writeFileSync(`dist-pwa/icon-${n}.png`, await pg.screenshot())
}
await br.close()
console.log('Дайын: dist-pwa/')
