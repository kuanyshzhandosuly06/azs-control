import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'
import path from 'node:path'

const r = (p: string) => path.resolve(__dirname, p)

// 1) ./supabase/client (қандай жолмен импортталса да) → жергілікті деректер қабаты
// 2) PGlite-тың ішіндегі wasm/data URL-дерін жою: біз оларды өзіміз (сығылған күйде) береміз
function azsOffline(): Plugin {
  return {
    name: 'azs-offline',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (/supabase\/client$/.test(source)) {
        const abs = source.startsWith('@/') ? r('src/' + source.slice(2)) : importer ? path.resolve(path.dirname(importer), source) : source
        if (abs.replace(/\\/g, '/').endsWith('src/lib/supabase/client')) return r('offline/localdb.ts')
      }
      return null
    },
    transform(code, id) {
      if (!id.includes('@electric-sql/pglite')) return null
      const out = code.replace(/new URL\(\s*["'`]\.?\/?(pglite\.wasm|pglite\.data|initdb\.wasm)["'`]\s*,\s*import\.meta\.url\s*\)/g, 'new URL("about:blank")')
      return out === code ? null : { code: out, map: null }
    },
  }
}

export default defineConfig({
  root: r('offline'),
  base: './',
  plugins: [azsOffline(), react(), viteSingleFile()],
  resolve: {
    alias: [
      { find: 'next/link', replacement: r('offline/shims/next-link.tsx') },
      { find: 'next/navigation', replacement: r('offline/shims/next-navigation.ts') },
      { find: /^@\//, replacement: r('src') + '/' },
    ],
  },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  build: { outDir: r('dist-offline'), emptyOutDir: true, target: 'es2022', assetsInlineLimit: 100000000, chunkSizeWarningLimit: 100000, cssCodeSplit: false },
  css: { postcss: r('.') },
})
