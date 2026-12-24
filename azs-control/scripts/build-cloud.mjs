// Бұлттық PWA: dist-cloud-pwa/  (Supabase URL мен жария кілті AZS_SUPABASE_URL, AZS_SUPABASE_KEY арқылы беріледі)
import { copyFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { execSync } from 'node:child_process'
if (!process.env.AZS_SUPABASE_URL || !process.env.AZS_SUPABASE_KEY) { console.error('AZS_SUPABASE_URL және AZS_SUPABASE_KEY керек'); process.exit(1) }
execSync('npx vite build -c vite.cloud.config.ts', { stdio: 'inherit' })
rmSync('dist-cloud-pwa', { recursive: true, force: true }); mkdirSync('dist-cloud-pwa', { recursive: true })
copyFileSync('dist-cloud/index.html', 'dist-cloud-pwa/index.html')
for (const f of ['manifest.webmanifest', 'sw.js']) copyFileSync(`cloud/pwa/${f}`, `dist-cloud-pwa/${f}`)
for (const n of [192, 512]) {
  const src = ['dist-pwa', '../docs'].map((d) => `${d}/icon-${n}.png`).find(existsSync)
  if (!src) throw new Error(`icon-${n}.png табылмады: алдымен node scripts/build-offline.mjs іске қосыңыз`)
  copyFileSync(src, `dist-cloud-pwa/icon-${n}.png`)
}
console.log('Дайын: dist-cloud-pwa/')
