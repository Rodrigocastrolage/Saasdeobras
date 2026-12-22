import Link from 'next/link'
import { Curva, type Ponto } from '@/componentes/curva'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { Avanco, ListaDicas, Selo } from '@/componentes/pecas'
import { comEmpresa } from '@/lib/banco'
import { data, dias, dinheiroCurto, hoje, plural, aComprar, somarDias } from '@/lib/formato'
import { analisarObra } from '@/lib/obra'
import { pode } from '@/lib/permissoes'
import { progressoPlanejado } from '@/lib/previsao'

const CONFIANCA = {
  baixa: 'Estimativa inicial: ainda há pouco avanço lançado para confiar na data.',
  media: 'Estimativa pela média desde o início. Atualize o cronograma toda semana para ela ficar mais precisa.',
  boa: 'Estimativa pelo ritmo das últimas semanas.',
}

export default async function Resumo({ params }: PropsObra) {
  const { u, obra } = await obraDaPagina((await params).id)
  const { analise: a, etapas, historico, aportes_centavos } = await comEmpresa(u, (q) => analisarObra(q, obra))
  const pronta = obra.situacao === 'concluida' || a.progresso >= 100, pausada = obra.situacao === 'pausada'
  const semPreco = a.materiais.filter((m) => m.falta_comprar > 0 && !m.preco).length
  const valores = pode(u, 'financeiro'), dia = hoje(), b = `/app/obras/${obra.id}`

  // Curva: 25 datas de planejado + as datas em que houve lançamento real.
  const total = dias(obra.inicio, obra.fim_previsto)
  const datas = new Set(Array.from({ length: 25 }, (_, i) => somarDias(obra.inicio, (total * i) / 24)))
  const real = new Map([[obra.inicio, 0], ...historico.map((h) => [h.data, h.progresso] as const)])
  for (const d of real.keys()) datas.add(d)
  const pontos: Ponto[] = [...datas].sort().map((d) => ({ data: d, planejado: progressoPlanejado(obra, etapas, d), real: d <= dia ? real.get(d) ?? null : null }))

  const comprar = a.materiais.filter((m) => m.falta_comprar > 0).sort((x, y) => (x.dias_de_estoque ?? 999) - (y.dias_de_estoque ?? 999) || y.custo_falta_centavos - x.custo_falta_centavos)

  return (
    <>
      <section className="folha">
        <div className="resumo">
          <div className="formulario" style={{ gap: '.4rem' }}>
            <h2>{pronta ? 'Situação' : 'Entrega no ritmo atual'}</h2>
            <p className="grande">{a.fim_estimado ? data(a.fim_estimado) : pronta ? 'Obra pronta' : pausada ? 'Pausada' : 'Sem previsão'}</p>
            {a.dias_restantes !== null && <p className="num">Faltam {plural(a.dias_restantes, 'dia', 'dias')} <Selo atraso={a.atraso_dias} /></p>}
            {!pronta && <p className="suave pequeno">{a.fim_estimado ? CONFIANCA[a.confianca] : pausada ? 'A previsão volta quando a obra for retomada.' : 'O avanço está lento demais para estimar uma data. Atualize o cronograma.'}</p>}
          </div>
          {valores && <>
            <div className="formulario" style={{ gap: '.4rem' }}>
              <h2>Gasto até agora</h2>
              <p className="medio">{dinheiroCurto(a.gasto_centavos)}</p>
              <div className="barra"><span className={a.gasto_centavos > obra.orcamento_centavos ? 'passou' : ''} style={{ width: `${Math.min(100, (a.gasto_centavos / (obra.orcamento_centavos || 1)) * 100)}%` }} /></div>
              <p className="suave pequeno num">de {dinheiroCurto(obra.orcamento_centavos)} orçados. {aportes_centavos > 0 && <>Caixa: {dinheiroCurto(a.saldo_centavos)}.</>}</p>
            </div>
            <div className="formulario" style={{ gap: '.4rem' }}>
              <h2>{pronta ? 'Custo final' : 'Custo final projetado'}</h2>
              <p className="medio">{dinheiroCurto(a.custo_final_centavos)}</p>
              <p>{!obra.orcamento_centavos ? <span className="selo">Sem orçamento cadastrado</span> : a.desvio_centavos > 0 ? <span className="selo ruim">{dinheiroCurto(a.desvio_centavos)} acima</span> : a.desvio_centavos < 0 ? <span className="selo bom">{dinheiroCurto(-a.desvio_centavos)} abaixo</span> : <span className="selo">Igual ao orçado</span>}</p>
              <p className="suave pequeno">{pronta ? 'Tudo o que foi lançado na obra.' : a.progresso >= 10 ? 'Se o resto custar o mesmo por ponto de avanço.' : 'Usa o orçamento até a obra passar de 10%.'}</p>
            </div>
          </>}
        </div>
        {obra.situacao !== 'concluida' && <Avanco real={a.progresso} planejado={pronta || pausada ? undefined : a.planejado} />}
      </section>

      {valores && (
        <section className="folha">
          <h2>O que fazer para economizar</h2>
          {a.dicas.length ? <ListaDicas dicas={a.dicas} /> : <p className="suave">Nada fora do normal. As dicas aparecem conforme você lança compras, usos e avanço.</p>}
        </section>
      )}

      <div className="duas">
        <section className="folha"><h2>Avanço da obra</h2><Curva pontos={pontos} /></section>
        <section className="folha">
          <h2>Falta comprar</h2>
          {comprar.length ? (
            <div className="rolagem"><table>
              <thead><tr><th>Material</th><th className="dir">Quantidade</th>{valores && <th className="dir">Custo</th>}</tr></thead>
              <tbody>{comprar.slice(0, 7).map((m) => (
                <tr key={m.id}>
                  <td>{m.nome}{m.dias_de_estoque !== null && <div className="suave pequeno">{m.estoque > 0 ? `estoque para ${plural(m.dias_de_estoque, 'dia', 'dias')}` : 'sem estoque'}</div>}</td>
                  <td className="dir">{aComprar(m.falta_comprar, m.unidade)}</td>
                  {valores && <td className="dir">{dinheiroCurto(m.custo_falta_centavos)}</td>}
                </tr>))}
              </tbody>
              {valores && <tfoot><tr><td><strong>Total</strong></td><td /><td className="dir"><strong>{dinheiroCurto(a.custo_material_falta_centavos)}</strong></td></tr></tfoot>}
            </table></div>
          ) : <p className="suave">{a.materiais.length ? 'Tudo comprado para o que falta executar.' : 'Monte a lista de materiais para saber quanto falta comprar.'}</p>}
          {valores && semPreco > 0 && <p className="aviso erro">{plural(semPreco, 'item sem preço', 'itens sem preço')}: o total está incompleto. Informe o preço em Materiais.</p>}
          <div className="acoes"><Link href={`${b}/materiais`}>Ver materiais</Link><Link href={`/app/assistente?obra=${obra.id}`}>Perguntar ao assistente</Link></div>
        </section>
      </div>
    </>
  )
}
