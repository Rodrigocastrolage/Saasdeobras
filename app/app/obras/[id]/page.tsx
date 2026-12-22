import Link from 'next/link'
import { Curva, type Ponto } from '@/componentes/curva'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { Alertas, Avanco, Cabecalho, Economia, emAlerta, Indicador, Prazo, Status } from '@/componentes/pecas'
import { comEmpresa } from '@/lib/banco'
import { aComprar, data, dias, dinheiroCurto, hoje, numero, plural, somarDias } from '@/lib/formato'
import { analisarObra, SITUACOES } from '@/lib/obra'
import { pode } from '@/lib/permissoes'
import { progressoPlanejado, type Dica } from '@/lib/previsao'

const CONFIANCA = {
  baixa: 'Estimativa inicial: ainda há pouco avanço lançado para confiar na data.',
  media: 'Estimativa pela média desde o início. Atualize o cronograma toda semana para ela ficar mais precisa.',
  boa: 'Estimativa pelo ritmo das últimas semanas.',
}

export default async function VisaoGeral({ params }: PropsObra) {
  const { u, obra } = await obraDaPagina((await params).id)
  const { analise: a, etapas, historico, aportes_centavos } = await comEmpresa(u, (q) => analisarObra(q, obra))
  const pronta = obra.situacao === 'concluida' || a.progresso >= 100, pausada = obra.situacao === 'pausada'
  const valores = pode(u, 'financeiro'), dia = hoje(), b = `/app/obras/${obra.id}`

  // Curva: 25 datas de planejado + as datas em que houve lançamento real.
  const total = dias(obra.inicio, obra.fim_previsto)
  const datas = new Set(Array.from({ length: 25 }, (_, i) => somarDias(obra.inicio, (total * i) / 24)))
  const real = new Map([[obra.inicio, 0], ...historico.map((h) => [h.data, h.progresso] as const)])
  for (const d of real.keys()) datas.add(d)
  const pontos: Ponto[] = [...datas].sort().map((d) => ({ data: d, planejado: progressoPlanejado(obra, etapas, d), real: d <= dia ? real.get(d) ?? null : null }))

  // As dicas citam valores. Quem é de campo recebe só os avisos de estoque, montados sem dinheiro.
  const alertas: Dica[] = valores ? a.dicas.filter((d) => d.nivel !== 'oportunidade')
    : pronta || pausada ? [] : a.materiais.filter(emAlerta).map((m) => ({
      nivel: 'urgente', titulo: m.estoque > 0 ? `${m.nome} acaba em ${plural(m.dias_de_estoque!, 'dia', 'dias')}` : `${m.nome} acabou`,
      detalhe: `Falta comprar ${aComprar(m.falta_comprar, m.unidade)}. Avise o escritório.`,
    }))
  const economia = valores ? a.dicas.filter((d) => d.nivel === 'oportunidade') : []
  const desvio = obra.orcamento_centavos ? (a.desvio_centavos / obra.orcamento_centavos) * 100 : 0

  return (
    <>
      <Cabecalho titulo={obra.nome} sub={[SITUACOES[obra.situacao], obra.area_m2 && `${numero(obra.area_m2)} m²`, obra.endereco].filter(Boolean).join(' · ')}>
        <Link className="botao discreto" href="/app">Trocar de obra</Link>
        <Link className="botao" href={`${b}/diario`}>Registrar o dia</Link>
      </Cabecalho>

      <div className="indicadores">
        <Indicador rotulo={pronta ? 'Situação' : 'Previsão de entrega'} valor={a.fim_estimado ? data(a.fim_estimado) : pronta ? 'Obra pronta' : pausada ? 'Pausada' : 'Sem previsão'}>
          {a.atraso_dias !== null ? <><Prazo atraso={a.atraso_dias} /> <span className="suave pequeno">combinado: {data(obra.fim_previsto)}</span></>
            : <span className="suave pequeno">{pronta ? `Entrega combinada: ${data(obra.fim_previsto)}` : pausada ? 'A previsão volta quando a obra for retomada.' : 'Atualize o cronograma para estimar a data.'}</span>}
        </Indicador>
        {valores ? <>
          <Indicador rotulo={pronta ? 'Custo final' : 'Custo final projetado'} valor={dinheiroCurto(a.custo_final_centavos)}>
            {!obra.orcamento_centavos ? <Status tom="neutro">Sem orçamento cadastrado</Status>
              : <Status tom={desvio > 15 ? 'ruim' : desvio > 0 ? 'atencao' : 'bom'}>{Math.abs(desvio) < 1 ? 'Dentro do orçado' : `${numero(Math.round(Math.abs(desvio)))}% ${desvio > 0 ? 'acima' : 'abaixo'} do orçado`}</Status>}
          </Indicador>
          <Indicador rotulo="Caixa da obra" valor={aportes_centavos > 0 ? dinheiroCurto(a.saldo_centavos) : 'Sem entradas'}>
            {aportes_centavos > 0 ? <Status tom={a.saldo_centavos < 0 ? 'ruim' : 'bom'}>{a.saldo_centavos < 0 ? 'Negativo' : 'Positivo'}</Status> : <span className="suave pequeno">Gasto até agora: {dinheiroCurto(a.gasto_centavos)}</span>}
          </Indicador>
        </> : <>
          <Indicador rotulo="Avanço" valor={`${Math.round(a.progresso)}%`}><span className="suave pequeno">o plano pedia {Math.round(a.planejado)}%</span></Indicador>
          <Indicador rotulo="Faltam" valor={a.dias_restantes === null ? '—' : plural(a.dias_restantes, 'dia', 'dias')}><span className="suave pequeno">no ritmo atual</span></Indicador>
        </>}
      </div>

      <div className="duas">
        <section className="folha">
          <div className="linha"><h2>Avanço x prazo</h2>{a.dias_restantes !== null && <span className="suave pequeno num">faltam {plural(a.dias_restantes, 'dia', 'dias')}</span>}</div>
          <Curva pontos={pontos} />
          {obra.situacao !== 'concluida' && <Avanco real={a.progresso} planejado={pronta || pausada ? undefined : a.planejado} />}
          {a.fim_estimado && <p className="suave pequeno">{CONFIANCA[a.confianca]}</p>}
        </section>
        <section className="folha">
          <h2>Precisa de atenção</h2>
          {alertas.length ? <Alertas dicas={alertas} /> : <p className="suave">Nada fora do normal agora.</p>}
        </section>
      </div>

      {valores && (
        <section className="folha">
          <h2>Onde dá para economizar</h2>
          {economia.length ? <Economia dicas={economia} /> : <p className="suave">Nenhuma oportunidade agora. Elas aparecem conforme você lança compras, usos e avanço.</p>}
        </section>
      )}
    </>
  )
}
