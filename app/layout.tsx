import type { Metadata, Viewport } from 'next'
import '@fontsource-variable/archivo/wdth.css'
import './globals.css'
import { APP } from '@/lib/formato'

export const metadata: Metadata = {
  title: { default: `${APP}: prazo, material e gasto da obra`, template: `%s | ${APP}` },
  icons: '/icon.svg',
  description: 'Diário de obra, controle de material e gasto, previsão de entrega e dicas de economia para engenheiros e empreiteiras.',
}
export const viewport: Viewport = { themeColor: '#15211c' }
// Toda página nasce por requisição: é o que permite o nonce da CSP.
export const dynamic = 'force-dynamic'

export default function Raiz({ children }: { children: React.ReactNode }) {
  return <html lang="pt-BR"><body>{children}</body></html>
}
