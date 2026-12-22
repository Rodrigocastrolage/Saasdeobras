import { LerNota } from '@/componentes/nota'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { Cabecalho } from '@/componentes/pecas'
import { comEmpresa } from '@/lib/banco'
import { hoje } from '@/lib/formato'
import { iaLigada } from '@/lib/ia'
import type { MaterialDaObra } from '@/lib/nota'
import { exigir } from '@/lib/sessao'

export default async function Nota({ params }: PropsObra) {
  await exigir('financeiro')
  const { u, obra } = await obraDaPagina((await params).id)
  const materiais = await comEmpresa(u, (q) => q<MaterialDaObra>(
    'select m.id, m.nome, m.unidade, e.nome as etapa from materiais m left join etapas e on e.id = m.etapa_id where m.obra_id = $1 order by m.nome, e.ordem', [obra.id]))
  return (
    <>
      <Cabecalho titulo="Ler nota" sub={obra.nome} />
      <LerNota obraId={obra.id} materiais={materiais} hoje={hoje()} foto={iaLigada()} />
    </>
  )
}
