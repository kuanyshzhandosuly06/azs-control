import type { Metadata, Viewport } from 'next'
import './globals.css'
import { ToastProvider } from '@/lib/hooks'
import KazakhValidation from '@/components/KazakhValidation'

export const metadata: Metadata = {
  title: 'AZS CONTROL — бекетті басқару жүйесі',
  description: 'Жанармай құю бекетін басқару және қаржылық есеп жүйесі (жеке қолдануға арналған)',
  robots: { index: false, follow: false },
}
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0a1330' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="kk">
      <body><KazakhValidation /><ToastProvider>{children}</ToastProvider></body>
    </html>
  )
}
