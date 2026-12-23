import type { Metadata, Viewport } from 'next'
import { cookies } from 'next/headers'
import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/jetbrains-mono/wght.css'
import './globals.css'
import { APP } from '@/lib/formato'

export const metadata: Metadata = {
  title: { default: `${APP}: prazo, material e dinheiro da obra`, template: `%s | ${APP}` },
  icons: { icon: '/icon.svg', apple: '/apple-icon.png' },
  appleWebApp: { capable: true, title: APP, statusBarStyle: 'default' },
  description: 'Diário de obra, controle de material e gasto, previsão de entrega e dicas de economia para engenheiros e empreiteiras.',
}
export const viewport: Viewport = { themeColor: '#111827', viewportFit: 'cover' }
// Toda página nasce por requisição: é o que permite o nonce da CSP.
export const dynamic = 'force-dynamic'

export default async function Raiz({ children }: { children: React.ReactNode }) {
  const escuro = (await cookies()).get('tema')?.value === 'escuro'
  return <html lang="pt-BR" data-tema={escuro ? 'escuro' : 'claro'}><body>{children}</body></html>
}
