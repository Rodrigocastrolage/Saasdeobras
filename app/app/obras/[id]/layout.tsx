import type { Metadata } from 'next'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'

export async function generateMetadata({ params }: PropsObra): Promise<Metadata> {
  return { title: (await obraDaPagina((await params).id)).obra.nome }
}

export default async function LayoutObra({ children, params }: PropsObra & { children: React.ReactNode }) {
  await obraDaPagina((await params).id)
  return children
}
