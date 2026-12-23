import type { MetadataRoute } from 'next'
import { APP } from '@/lib/formato'

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/app', name: APP, short_name: APP, description: 'Diário, material, dinheiro e prazo da obra.', lang: 'pt-BR',
    start_url: '/app', scope: '/', display: 'standalone', background_color: '#f6f7f9', theme_color: '#111827',
    icons: [
      { src: '/icones/192.png', sizes: '192x192', type: 'image/png' }, { src: '/icones/512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icones/recorte.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
