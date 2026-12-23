import Link from 'next/link'
import { notFound } from 'next/navigation'
import { desfazerPagamento } from '@/acoes/gestao'
import { excluirLancamento } from '@/acoes/obras'
import { BotaoConfirmar } from '@/componentes/formulario'
import { obraDaPagina } from '@/componentes/pagina-obra'
import { Cabecalho, Indicador } from '@/componentes/pecas'
import { Recibo } from '@/componentes/recibo'
import { comEmpresa } from '@/lib/banco'
import { abertosPorPessoa, aPagar } from '@/lib/equipe-obra'
import { data, dinheiro, dinheiroCurto, hoje, numero, plural } from '@/lib/formato'
import { ehUuid } from '@/lib/obra'
import { exigir } from '@/lib/sessao'

const MOSTRAR = 40

export default async function Ficha({ params }: { params: Promise<{ id: string; pessoa: string }> }) {
  await exigir('financeiro')
  const { id, pessoa } = await params
  const { u, obra } = await obraDaPagina(id)
  if (!ehUuid(pessoa)) notFound()
  const mes = hoje().slice(0, 7)
  const f = await comEmpresa(u, async (q) => {
    const [t] = await q('select * from trabalhadores where id = $1 and obra_id = $2', [pessoa, obra.id])
    return t && {
      t, aberto: (await abertosPorPessoa(q, obra.id)).find((a) => a.trabalhador_id === t.id),
      totais: (await q(`select coalesce(sum(dias), 0) as dias, coalesce(sum(dias) filter (where to_char(data, 'YYYY-MM') = $2), 0) as no_mes from presencas where trabalhador_id = $1`, [t.id, mes]))[0],
      dias: await q('select data, dias, lancamento_id is not null as paga from presencas where trabalhador_id = $1 order by data desc limit 31', [t.id]),
      pagamentos: await q(`select l.id, coalesce((select v.acertado_em from vales v where v.lancamento_id = l.id and v.acerto_id = l.id), l.data) as data, p.dias, p.de, p.ate, p.bruto, coalesce((select sum(v.valor_centavos) from vales v where v.acerto_id = l.id), 0)::bigint as vales
                             from (select lancamento_id, sum(dias) as dias, min(data) as de, max(data) as ate, sum(round(dias * diaria_centavos))::bigint as bruto from presencas where trabalhador_id = $1 and lancamento_id is not null group by 1) p
                             join lancamentos l on l.id = p.lancamento_id order by 2 desc, l.criado_em desc limit ${MOSTRAR}`, [t.id]),
      vales: await q(`select lancamento_id, data, valor_centavos, acerto_id is not null as descontado from vales where trabalhador_id = $1 order by data desc, criado_em desc limit ${MOSTRAR}`, [t.id]),
      ferramentas: await q(`select id, nome, quantidade, onde from equipamentos where obra_id = $1 and devolvido_em is null and lower(trim(responsavel)) = lower(trim($2)) order by nome limit 20`, [obra.id, t.nome]),
    }
  })
  if (!f) notFound()
  const { t, aberto, totais } = f

  return (
    <>
      <Cabecalho titulo={t.nome} sub={[t.funcao, `${dinheiro(t.diaria_centavos)} por dia`, !t.ativo && 'saiu da obra'].filter(Boolean).join(' · ')}>
        <Link className="botao discreto" href={`/app/obras/${obra.id}/mao-de-obra`}>Voltar</Link>
        {t.telefone && <a className="botao discreto" href={`tel:${t.telefone.replace(/[^\d+]/g, '')}`}>Ligar</a>}
      </Cabecalho>
      <div className="indicadores menor">
        <Indicador rotulo="A pagar" valor={dinheiroCurto(aPagar(aberto))} tom={aPagar(aberto) ? 'atencao' : undefined}>
          {aberto && <p className="suave pequeno">{plural(aberto.dias, 'dia', 'dias')} em aberto{aberto.vales > 0 && `, vale de ${dinheiro(aberto.vales)}`}</p>}</Indicador>
        <Indicador rotulo="Dias neste mês" valor={numero(totais.no_mes)} />
        <Indicador rotulo="Dias na obra" valor={numero(totais.dias)} />
      </div>
      {aberto && aberto.vales > aberto.diarias && <p className="aviso atencao">Os vales passam {dinheiro(aberto.vales - aberto.diarias)} das diárias em aberto. O desconto acontece quando os dias trabalhados cobrirem o valor.</p>}

      <section className="folha"><h2>Pagamentos</h2>
        {f.pagamentos.length ? <ul className="extrato">{f.pagamentos.map((p) => (
          <li key={p.id}><div><h3>{data(p.data)}</h3><p className="suave pequeno">{plural(p.dias, 'dia', 'dias')}, {p.de === p.ate ? data(p.de) : `${data(p.de)} a ${data(p.ate)}`}</p>
            {p.vales > 0 && <p className="suave pequeno num">{dinheiro(p.bruto)} menos {dinheiro(p.vales)} de vale</p>}</div>
            <div className="dir"><span className="mono">{dinheiro(p.bruto - p.vales)}</span>
              <div className="acoes fim"><Recibo lancamento={p.id} tipo="pagamento" /><BotaoConfirmar acao={desfazerPagamento} campos={{ lancamento_id: p.id }} texto="Desfazer" pergunta="Desfazer este pagamento? Os dias e os vales voltam a ficar em aberto." /></div></div></li>))}</ul>
          : <p className="suave">Nenhum pagamento de diária ainda.</p>}
      </section>

      {f.vales.length > 0 && <section className="folha"><h2>Vales</h2>
        <ul className="extrato">{f.vales.map((v) => (
          <li key={v.lancamento_id}><div><h3>{data(v.data)}</h3><p className="suave pequeno">{v.descontado ? 'Já descontado' : 'Sai do próximo pagamento'}</p></div>
            <div className="dir"><span className="mono">{dinheiro(v.valor_centavos)}</span>
              <div className="acoes fim"><Recibo lancamento={v.lancamento_id} tipo="vale" />{!v.descontado && <BotaoConfirmar acao={excluirLancamento} campos={{ lancamento_id: v.lancamento_id }} texto="Excluir" pergunta="Excluir este vale? Ele sai de Dinheiro também." />}</div></div></li>))}</ul>
      </section>}

      {f.ferramentas.length > 0 && <section className="folha"><div className="linha"><h2>Ferramentas com {t.nome}</h2><Link href={`/app/obras/${obra.id}/ferramentas`}>Ver todas</Link></div>
        <ul className="extrato">{f.ferramentas.map((e) => <li key={e.id}><h3>{e.quantidade > 1 && `${e.quantidade} × `}{e.nome}</h3><span className="suave pequeno">{e.onde}</span></li>)}</ul>
      </section>}

      <section className="folha"><h2>Últimos dias trabalhados</h2>
        {f.dias.length ? <ul className="extrato">{f.dias.map((d) => <li key={d.data}><span className="num">{data(d.data)}</span><span className="suave pequeno">{d.dias === 1 ? 'Dia inteiro' : 'Meio dia'} · {d.paga ? 'pago' : 'em aberto'}</span></li>)}</ul>
          : <p className="suave">Marque a presença em Mão de obra para os dias aparecerem aqui.</p>}
      </section>
    </>
  )
}
