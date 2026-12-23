import Link from 'next/link'
import { Curva, type Ponto } from '@/componentes/curva'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { Alertas, Anel, Cabecalho, Duracao, Economia, Meses, Prazo, Status } from '@/componentes/pecas'
import { alugueisAbertos } from '@/lib/aluguel'
import { avisosDaObra, contasAbertas } from '@/lib/avisos'
import { comEmpresa } from '@/lib/banco'
import { aComprar, data, dias, dinheiroCurto, hoje, numero, plural, somarDias } from '@/lib/formato'
import { analisarObra, CLIMAS, SITUACOES } from '@/lib/obra'
import { diariasEmAberto, dinheiroPorMes, ultimosRegistros } from '@/lib/painel'
import { pode } from '@/lib/permissoes'
import { chavePublica } from '@/lib/push'
import { estoqueEmAlerta, progressoPlanejado } from '@/lib/previsao'

const CONFIANCA = {
  baixa: 'Estimativa inicial: ainda há pouco avanço lançado para confiar na data.',
  media: 'Estimativa pela média desde o início. Atualize o cronograma toda semana para ela ficar mais precisa.',
  boa: 'Estimativa pelo ritmo das últimas semanas.',
}

export default async function VisaoGeral({ params }: PropsObra) {
  const { u, obra } = await obraDaPagina((await params).id)
  const valores = pode(u, 'financeiro'), dia = hoje(), b = `/app/obras/${obra.id}`
  // Extrato, contas e diárias só são buscados para quem vê dinheiro. `analise` traz totais: não passe inteira a componente cliente.
  const { analise: a, etapas, historico, aportes_centavos, contas, alugueis, meses, diarias, fotos, diario } = await comEmpresa(u, async (q) => ({
    ...(await analisarObra(q, obra)), ...(await ultimosRegistros(q, obra.id)),
    contas: valores ? await contasAbertas(q, obra.id) : [], alugueis: await alugueisAbertos(q, obra.id, valores), meses: valores ? await dinheiroPorMes(q, obra.id, dia) : [], diarias: valores ? await diariasEmAberto(q, obra.id) : 0,
  }))
  const pronta = obra.situacao === 'concluida' || a.progresso >= 100, pausada = obra.situacao === 'pausada'

  // Curva: 25 datas de planejado + as datas em que houve lançamento real.
  const total = dias(obra.inicio, obra.fim_previsto)
  const datas = new Set(Array.from({ length: 25 }, (_, i) => somarDias(obra.inicio, (total * i) / 24)))
  const real = new Map([[obra.inicio, 0], ...historico.map((h) => [h.data, h.progresso] as const)])
  for (const d of real.keys()) datas.add(d)
  const pontos: Ponto[] = [...datas].sort().map((d) => ({ data: d, planejado: progressoPlanejado(obra, etapas, d), real: d <= dia ? real.get(d) ?? null : null }))

  const alertas = avisosDaObra({ obra, analise: a, etapas, contas, alugueis, aportes_centavos }, valores, dia)
  const economia = valores ? a.dicas.filter((d) => d.nivel === 'oportunidade') : []
  const desvio = obra.orcamento_centavos ? (a.desvio_centavos / obra.orcamento_centavos) * 100 : 0

  const semana = somarDias(dia, 7), pagar = contas.filter((c) => c.tipo === 'pagar' && c.vencimento <= semana), vencidas = pagar.filter((c) => c.vencimento < dia)
  const total7 = pagar.reduce((s, c) => s + c.valor_centavos, 0), usado = obra.orcamento_centavos ? (a.gasto_centavos / obra.orcamento_centavos) * 100 : 0
  const fazendo = etapas.filter((e) => e.progresso > 0 && e.progresso < 100), proxima = etapas.find((e) => e.progresso === 0)
  const estoque = a.materiais.filter((m) => m.dias_de_estoque !== null && m.falta_comprar > 0).sort((x, y) => x.dias_de_estoque! - y.dias_de_estoque!).slice(0, 6)
  const acabando = a.materiais.filter(estoqueEmAlerta).length, atrasadas = etapas.filter((e) => e.progresso < 100 && e.fim_previsto < dia).length

  return (
    <>
      <Cabecalho titulo={obra.nome} sub={[SITUACOES[obra.situacao], obra.area_m2 && `${numero(obra.area_m2)} m²`, obra.endereco].filter(Boolean).join(' · ')}>
        <Link className="botao discreto" href="/app">Trocar de obra</Link>
        {pode(u, 'obras') && <Link className="botao discreto" href={`${b}/relatorio`}>Relatório</Link>}
        <Link className="botao" href={`${b}/diario`}>Registrar o dia</Link>
      </Cabecalho>

      <section className="topo" aria-label="Situação da obra">
        <Anel real={a.progresso} planejado={pronta || pausada ? undefined : a.planejado} />
        <dl>
          <dt>{pronta ? 'Situação' : 'Previsão de entrega'}</dt>
          <dd className="grande">{a.fim_estimado ? data(a.fim_estimado) : pronta ? 'Obra pronta' : pausada ? 'Pausada' : 'Sem previsão'}</dd>
          <dd>{a.atraso_dias !== null ? <Prazo atraso={a.atraso_dias} /> : <span className="suave pequeno">{pronta ? 'Parabéns pela entrega.' : pausada ? 'A previsão volta quando a obra for retomada.' : 'Atualize o cronograma para estimar a data.'}</span>}</dd>
        </dl>
        <dl className="lado">
          <div><dt>Entrega combinada</dt><dd className="num">{data(obra.fim_previsto)}</dd></div>
          <div><dt>{fazendo.length ? 'Fazendo agora' : 'Próxima etapa'}</dt><dd>{fazendo.length ? `${fazendo.slice(0, 2).map((e) => e.nome).join(', ')}${fazendo.length > 2 ? ` e mais ${fazendo.length - 2}` : ''}` : proxima?.nome ?? 'Todas prontas'}</dd></div>
        </dl>
      </section>

      <div className="numeros">
        {valores ? <>
          <Numero href={`${b}/dinheiro`} rotulo="Gasto até agora" valor={dinheiroCurto(a.gasto_centavos)}>
            {obra.orcamento_centavos ? <><span className="barra" aria-hidden="true"><span style={{ width: `${Math.min(100, usado)}%` }} /></span><span className="suave pequeno">{numero(Math.round(usado))}% do orçamento</span></> : <span className="suave pequeno">sem orçamento cadastrado</span>}
          </Numero>
          <Numero href={`${b}/dinheiro`} rotulo={pronta ? 'Custo final' : 'Custo final projetado'} valor={dinheiroCurto(a.custo_final_centavos)}>
            {!!obra.orcamento_centavos && <Status tom={desvio > 15 ? 'ruim' : desvio > 0 ? 'atencao' : 'bom'}>{Math.abs(desvio) < 1 ? 'Dentro do orçado' : `${numero(Math.round(Math.abs(desvio)))}% ${desvio > 0 ? 'acima' : 'abaixo'} do orçado`}</Status>}
          </Numero>
          <Numero href={`${b}/dinheiro`} rotulo="Caixa da obra" valor={aportes_centavos > 0 ? dinheiroCurto(a.saldo_centavos) : 'Sem entradas'}>
            {aportes_centavos > 0 ? <Status tom={a.saldo_centavos < 0 ? 'ruim' : 'bom'}>{a.saldo_centavos < 0 ? 'Negativo' : 'Positivo'}</Status> : <span className="suave pequeno">lance o que o cliente pagou</span>}
          </Numero>
          <Numero href={`${b}/contas`} rotulo="A pagar em 7 dias" valor={dinheiroCurto(total7 + diarias)}>
            {vencidas.length > 0 ? <Status tom="ruim">{plural(vencidas.length, 'conta vencida', 'contas vencidas')}</Status> : <span className="suave pequeno">{[pagar.length && plural(pagar.length, 'conta', 'contas'), diarias && `${dinheiroCurto(diarias)} em diárias`].filter(Boolean).join(' + ') || 'nada vencendo'}</span>}
          </Numero>
        </> : <>
          <Numero href={`${b}/cronograma`} rotulo="Faltam" valor={a.dias_restantes === null ? 'Sem previsão' : plural(a.dias_restantes, 'dia', 'dias')}><span className="suave pequeno">no ritmo atual</span></Numero>
          <Numero href={`${b}/cronograma`} rotulo="Etapas atrasadas" valor={numero(atrasadas)}><span className="suave pequeno">de {etapas.length}</span></Numero>
          <Numero href={`${b}/materiais`} rotulo="Materiais acabando" valor={numero(acabando)}><span className="suave pequeno">duram até 7 dias</span></Numero>
          <Numero href={`${b}/diario`} rotulo="Último diário" valor={diario ? data(diario.data).slice(0, 5) : 'Nenhum'}><span className="suave pequeno">{diario ? plural(diario.equipe, 'pessoa', 'pessoas') : 'registre o dia de hoje'}</span></Numero>
        </>}
      </div>

      <div className="duas">
        <div className="pilha">
          <section className="folha">
            <div className="linha"><h2>Avanço x prazo</h2>{a.dias_restantes !== null && <span className="suave pequeno num">faltam {plural(a.dias_restantes, 'dia', 'dias')}</span>}</div>
            <Curva pontos={pontos} />
            {a.fim_estimado && <p className="suave pequeno">{CONFIANCA[a.confianca]}</p>}
          </section>
          {valores && meses.some((m) => m.entrou || m.saiu) && <section className="folha"><div className="linha"><h2>Dinheiro por mês</h2><Link href={`${b}/dinheiro`}>Ver tudo</Link></div><Meses meses={meses} /></section>}
        </div>
        <section className="folha primeiro">
          <h2>Precisa de atenção</h2>
          {alertas.length ? <Alertas dicas={alertas.slice(0, 4)} /> : <p className="suave">Nada fora do normal agora.</p>}
          {alertas.length > 4 && <div className="maisavisos">{alertas.slice(4).map((d) => (
            <details key={d.chave}><summary><i className={d.nivel} aria-hidden="true" />{d.titulo}</summary><p className="suave pequeno">{d.detalhe}</p></details>))}</div>}
          {chavePublica() && <p className="pequeno"><Link href="/app/conta#avisos">Receber estes avisos no celular</Link></p>}
        </section>
      </div>

      <div className="tres">
        <section className="folha"><div className="linha"><h2>Etapas</h2><Link href={`${b}/cronograma`}>Cronograma</Link></div>
          {etapas.length ? <ul className="andamento">{etapas.map((e) => (
            <li key={e.id} className={e.progresso >= 100 ? 'feita' : undefined}><span>{e.nome}</span><span className="num">{e.progresso < 100 && e.fim_previsto < dia ? <Status tom="ruim">{Math.floor(e.progresso)}%, atrasada</Status> : `${Math.floor(e.progresso)}%`}</span><span className="barra" aria-hidden="true"><span style={{ width: `${e.progresso}%` }} /></span></li>))}</ul>
            : <p className="suave">Nenhuma etapa cadastrada.</p>}
        </section>
        <section className="folha"><div className="linha"><h2>Estoque</h2><Link href={`${b}/materiais`}>Materiais</Link></div>
          {estoque.length ? <ul className="extrato">{estoque.map((m) => (
            <li key={m.id}><div><h3>{m.nome}</h3><p className="suave pequeno">falta comprar {aComprar(m.falta_comprar, m.unidade)}</p></div><div className="dir"><Duracao m={m} /></div></li>))}</ul>
            : <p className="suave">Quando você lançar compras e usos, aparece aqui quantos dias cada material ainda dura.</p>}
        </section>
        <div className="pilha">
        <section className="folha"><div className="linha"><h2>Último diário</h2><Link href={`${b}/diario`}>Diário</Link></div>
          {diario ? <><p className="suave pequeno num">{[data(diario.data), CLIMAS[diario.clima_manha as keyof typeof CLIMAS], plural(diario.equipe, 'pessoa', 'pessoas')].join(' · ')}</p>
            {!diario.praticavel && <Status tom="ruim">Sem condição de trabalho</Status>}<p className="trecho">{diario.atividades}</p>{diario.autor && <p className="suave pequeno">Registrado por {diario.autor}</p>}</>
            : <p className="suave">Nenhum dia registrado ainda.</p>}
        </section>
        {fotos.length > 0 && <section className="folha"><div className="linha"><h2>Últimas fotos</h2><Link href={`${b}/diario`}>Ver no diário</Link></div>
        <div className="galeria">{fotos.map((f, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <a key={f.id} href={`/api/fotos/${f.id}`} target="_blank" rel="noreferrer"><img src={`/api/fotos/${f.id}`} alt={`Foto ${i + 1}, de ${data(f.data)}`} loading="lazy" /></a>))}</div></section>}
        </div>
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

const Numero = ({ href, rotulo, valor, children }: { href: string; rotulo: string; valor: string; children?: React.ReactNode }) => (
  <Link className="folha numero" href={href}><span>{rotulo}</span><strong>{valor}</strong>{children}</Link>
)
