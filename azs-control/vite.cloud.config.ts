import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'
import path from 'node:path'

const r = (p: string) => path.resolve(__dirname, p)

// ./supabase/client → бұлттық клиент (Supabase URL мен жария кілті жинау кезінде беріледі)
function azsCloud(): Plugin {
  return {
    name: 'azs-cloud',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (/supabase\/client$/.test(source)) {
        const abs = source.startsWith('@/') ? r('src/' + source.slice(2)) : importer ? path.resolve(path.dirname(importer), source) : source
        if (abs.replace(/\\/g, '/').endsWith('src/lib/supabase/client')) return r('cloud/client.ts')
      }
      return null
    },
  }
}

export default defineConfig({
  root: r('cloud'),
  base: './',
  plugins: [azsCloud(), react(), viteSingleFile()],
  define: {
    __SUPABASE_URL__: JSON.stringify(process.env.AZS_SUPABASE_URL ?? ''),
    __SUPABASE_KEY__: JSON.stringify(process.env.AZS_SUPABASE_KEY ?? ''),
  },
  resolve: {
    alias: [
      { find: 'next/link', replacement: r('offline/shims/next-link.tsx') },
      { find: 'next/navigation', replacement: r('offline/shims/next-navigation.ts') },
      { find: /^@\//, replacement: r('src') + '/' },
    ],
  },
  build: { outDir: r('dist-cloud'), emptyOutDir: true, target: 'es2022', assetsInlineLimit: 100000000, chunkSizeWarningLimit: 100000, cssCodeSplit: false },
  css: { postcss: r('.') },
})
