import type { Metadata } from 'next'
import Link from 'next/link'
import { criarExemplo } from '@/acoes/obras'
import { Formulario } from '@/componentes/formulario'
import { Avanco, Cabecalho, Prazo, Status } from '@/componentes/pecas'
import { comEmpresa } from '@/lib/banco'
import { data, dinheiroCurto, plural } from '@/lib/formato'
import { analisarObra, listarObras, SITUACOES } from '@/lib/obra'
import { pode } from '@/lib/permissoes'
import { exigir } from '@/lib/sessao'

export const metadata: Metadata = { title: 'Obras' }

export default async function Painel() {
  const u = await exigir()
  const obras = await comEmpresa(u, async (q) => {
    const r = []
    for (const o of await listarObras(q)) r.push({ o, a: (await analisarObra(q, o)).analise })
    return r
  })
  const edita = pode(u, 'obras'), valores = pode(u, 'financeiro')

  if (!obras.length) return (
    <>
      <Cabecalho titulo="Nenhuma obra ainda" />
      {edita ? (
        <div className="obras">
          <section className="folha"><h2>Cadastre sua primeira obra</h2><p className="suave">Nome, prazo e orçamento bastam para começar. As etapas mais comuns já vêm prontas.</p>
            <div className="acoes"><Link className="botao" href="/app/obras/nova">Cadastrar obra</Link></div></section>
          <section className="folha"><h2>Quer ver funcionando antes?</h2><p className="suave">Abra uma casa fictícia com quatro meses de lançamentos. Depois é só excluir.</p>
            <Formulario acao={criarExemplo} botao="Abrir obra de exemplo" tipo="discreto" /></section>
        </div>
      ) : <p className="suave">Quando o engenheiro cadastrar uma obra, ela aparece aqui.</p>}
    </>
  )

  return (
    <>
      <Cabecalho titulo="Obras" sub={plural(obras.length, 'obra', 'obras')}>{edita && <Link className="botao" href="/app/obras/nova">Cadastrar obra</Link>}</Cabecalho>
      <div className="obras">
        {obras.map(({ o, a }) => (
          <Link key={o.id} className="folha" href={`/app/obras/${o.id}`}>
            <div><h2>{o.nome}</h2><p className="suave pequeno">{o.endereco || SITUACOES[o.situacao]}</p></div>
            <div className="linha">
              <div><p className="rotulo">Previsão de entrega</p><p className="num"><strong>{o.situacao !== 'andamento' ? SITUACOES[o.situacao] : a.fim_estimado ? data(a.fim_estimado) : a.progresso >= 100 ? 'Pronta para entregar' : 'Sem ritmo para prever'}</strong></p></div>
              {o.situacao === 'pausada' ? <Status tom="neutro">Pausada</Status> : <Prazo atraso={a.atraso_dias} />}
            </div>
            <Avanco real={a.progresso} planejado={o.situacao === 'andamento' ? a.planejado : undefined} />
            {valores && <p className="num suave pequeno">Gasto {dinheiroCurto(a.gasto_centavos)} de {dinheiroCurto(o.orcamento_centavos)}</p>}
          </Link>
        ))}
      </div>
    </>
  )
}
