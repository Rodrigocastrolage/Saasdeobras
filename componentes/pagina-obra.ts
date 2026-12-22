import { cache } from 'react'
import { notFound } from 'next/navigation'
import { comEmpresa } from '@/lib/banco'
import { buscarObra } from '@/lib/obra'
import { exigir } from '@/lib/sessao'

export const obraDaPagina = cache(async (id: string) => {
  const u = await exigir()
  const obra = await comEmpresa(u, (q) => buscarObra(q, id))
  if (!obra) notFound()
  return { u, obra }
})
export type PropsObra = { params: Promise<{ id: string }> }
