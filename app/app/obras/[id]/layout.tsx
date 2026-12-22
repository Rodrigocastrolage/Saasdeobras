import type { Metadata } from 'next'
import { Navegacao } from '@/componentes/navegacao'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { data, numero } from '@/lib/formato'
import { SITUACOES } from '@/lib/obra'
import { pode } from '@/lib/permissoes'

export async function generateMetadata({ params }: PropsObra): Promise<Metadata> {
  return { title: (await obraDaPagina((await params).id)).obra.nome }
}

export default async function LayoutObra({ children, params }: PropsObra & { children: React.ReactNode }) {
  const { u, obra } = await obraDaPagina((await params).id)
  const b = `/app/obras/${obra.id}`
  const abas: [string, string][] = [[b, 'Resumo'], [`${b}/materiais`, 'Materiais'], [`${b}/diario`, 'Diário'], [`${b}/cronograma`, 'Cronograma']]
  if (pode(u, 'financeiro')) abas.splice(2, 0, [`${b}/dinheiro`, 'Dinheiro'])
  if (pode(u, 'obras')) abas.push([`${b}/ajustes`, 'Ajustes'])
  return (
    <>
      <div className="placa">
        <header><h1>{obra.nome}</h1>{obra.endereco && <p>{obra.endereco}</p>}</header>
        <dl>
          <div><dt>Situação</dt><dd>{SITUACOES[obra.situacao]}</dd></div>
          {obra.area_m2 && <div><dt>Área</dt><dd>{numero(obra.area_m2)} m²</dd></div>}
          <div><dt>Início</dt><dd>{data(obra.inicio)}</dd></div>
          <div><dt>Entrega combinada</dt><dd>{data(obra.fim_previsto)}</dd></div>
        </dl>
        <Navegacao className="abas" rotulo="Partes da obra" itens={abas} />
      </div>
      {children}
    </>
  )
}
