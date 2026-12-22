import type { Metadata } from 'next'
import { Calculadora } from '@/componentes/calculadora'
import { Cabecalho } from '@/componentes/pecas'
import { comEmpresa } from '@/lib/banco'
import { listarObras } from '@/lib/obra'
import { pode } from '@/lib/permissoes'
import { exigir } from '@/lib/sessao'

export const metadata: Metadata = { title: 'Calculadora de material' }

export default async function Pagina({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const u = await exigir()
  const obras = pode(u, 'obras') ? (await comEmpresa(u, listarObras)).filter((o) => o.situacao !== 'concluida').map(({ id, nome }) => ({ id, nome })) : []
  const { obra } = await searchParams
  return <><Cabecalho titulo="Calculadora" sub="Da medida para a quantidade de material" /><Calculadora obras={obras} obraId={obras.find((o) => o.id === obra)?.id} /></>
}
