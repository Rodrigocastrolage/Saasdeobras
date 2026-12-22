import type { Metadata } from 'next'
import { Calculadora } from '@/componentes/calculadora'
import { comEmpresa } from '@/lib/banco'
import { listarObras } from '@/lib/obra'
import { pode } from '@/lib/permissoes'
import { exigir } from '@/lib/sessao'

export const metadata: Metadata = { title: 'Calculadora de material' }

export default async function Pagina() {
  const u = await exigir()
  const obras = pode(u, 'obras') ? (await comEmpresa(u, listarObras)).filter((o) => o.situacao !== 'concluida').map(({ id, nome }) => ({ id, nome })) : []
  return <><h1>Calculadora de material</h1><Calculadora obras={obras} /></>
}
