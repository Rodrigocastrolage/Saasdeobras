import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { Cabecalho } from '@/componentes/pecas'
import { Relatorio } from '@/componentes/relatorio'
import { pode } from '@/lib/permissoes'
import { PERIODOS } from '@/lib/relatorio'
import { exigir } from '@/lib/sessao'

export default async function PaginaRelatorio({ params }: PropsObra) {
  await exigir('obras')
  const { u, obra } = await obraDaPagina((await params).id)
  return (
    <>
      <Cabecalho titulo="Relatório para o cliente" sub={obra.nome} />
      <Relatorio obraId={obra.id} nome={obra.nome} valores={pode(u, 'financeiro')} periodos={[7, 15, 30, 0].map((d) => [String(d), PERIODOS[d as keyof typeof PERIODOS]])} />
    </>
  )
}
