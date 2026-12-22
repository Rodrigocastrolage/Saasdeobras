import type { Metadata } from 'next'
import Link from 'next/link'
import { criarExemplo } from '@/acoes/obras'
import { Formulario } from '@/componentes/formulario'
import { Avanco, Selo } from '@/componentes/pecas'
import { comEmpresa } from '@/lib/banco'
import { data, dinheiroCurto } from '@/lib/formato'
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
      <h1>Nenhuma obra ainda</h1>
      {edita ? (
        <div className="duas">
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
      <div className="topo"><h1>Obras</h1>{edita && <Link className="botao" href="/app/obras/nova">Cadastrar obra</Link>}</div>
      <div className="placas">
        {obras.map(({ o, a }) => (
          <Link key={o.id} className="placa" href={`/app/obras/${o.id}`}>
            <header><h2>{o.nome}</h2><p>{o.endereco || SITUACOES[o.situacao]}</p></header>
            <div className="corpo">
              <Avanco real={a.progresso} planejado={o.situacao === 'andamento' ? a.planejado : undefined} />
              <p className="num">{o.situacao !== 'andamento' ? SITUACOES[o.situacao] : a.fim_estimado ? <>Entrega em <strong>{data(a.fim_estimado)}</strong> <Selo atraso={a.atraso_dias} /></> : a.progresso >= 100 ? 'Pronta para entregar' : 'Sem ritmo para prever a entrega'}</p>
              {valores && <p className="num suave">Gasto {dinheiroCurto(a.gasto_centavos)} de {dinheiroCurto(o.orcamento_centavos)}</p>}
            </div>
          </Link>
        ))}
      </div>
    </>
  )
}
