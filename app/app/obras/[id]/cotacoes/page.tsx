import Link from 'next/link'
import { criarCotacao } from '@/acoes/gestao'
import { Formulario } from '@/componentes/formulario'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { Cabecalho, Status } from '@/componentes/pecas'
import { comEmpresa } from '@/lib/banco'
import { data, plural, quantidade } from '@/lib/formato'
import { analisarObra } from '@/lib/obra'
import { exigir } from '@/lib/sessao'

export default async function Cotacoes({ params }: PropsObra) {
  await exigir('financeiro')
  const { u, obra } = await obraDaPagina((await params).id)
  const { analise, lista } = await comEmpresa(u, async (q) => ({
    analise: (await analisarObra(q, obra)).analise,
    lista: await q(`select c.id, c.titulo, c.criado_em::date as data, (select count(*) from propostas p where p.cotacao_id = c.id) as lojas,
                           count(i.id) as itens, count(i.movimento_id) as comprados
                      from cotacoes c left join cotacao_itens i on i.cotacao_id = c.id where c.obra_id = $1 group by c.id order by c.criado_em desc limit 50`, [obra.id]),
  }))
  // O que falta comprar vem primeiro e já preenchido, arredondado para cima.
  const materiais = [...analise.materiais].sort((a, b) => Number(b.falta_comprar > 0) - Number(a.falta_comprar > 0) || b.custo_falta_centavos - a.custo_falta_centavos)
  return (
    <>
      <Cabecalho titulo="Cotações" sub={obra.nome} />
      <div className="duas">
        <section className="folha"><h2>Nova cotação</h2>
          {materiais.length ? <Formulario acao={criarCotacao} botao="Criar cotação">
            <input type="hidden" name="obra_id" value={obra.id} />
            <label>Nome (opcional)<input name="titulo" maxLength={120} placeholder="Material da cobertura" /></label>
            <p className="suave pequeno">Já vem preenchido com o que falta comprar. Apague a quantidade do que não quer cotar.</p>
            <ul className="cotar">{materiais.map((m) => (
              <li key={m.id}><label htmlFor={`q${m.id}`}><strong>{m.nome}</strong><span className="suave pequeno">{m.falta_comprar > 0 ? `faltam ${quantidade(Math.ceil(m.falta_comprar * 10 - 1e-6) / 10, m.unidade)}` : 'não falta comprar'}</span></label>
                <span className="medida"><input id={`q${m.id}`} name={`q_${m.id}`} inputMode="decimal" defaultValue={m.falta_comprar > 0 ? String(Math.ceil(m.falta_comprar - 1e-6)) : ''} /><span className="suave pequeno">{m.unidade}</span></span></li>))}</ul>
          </Formulario> : <p className="suave">Monte primeiro a lista em <Link href={`/app/obras/${obra.id}/materiais`}>Materiais</Link>.</p>}
        </section>
        <section className="folha"><h2>Cotações da obra</h2>
          {lista.length ? <ul className="extrato">{lista.map((c) => (
            <li key={c.id}><div><h3><Link href={`/app/obras/${obra.id}/cotacoes/${c.id}`}>{c.titulo}</Link></h3><p className="suave pequeno">{data(c.data)} · {plural(c.itens, 'material', 'materiais')} · {plural(c.lojas, 'loja', 'lojas')}</p></div>
              <div className="dir">{c.itens > 0 && c.comprados === c.itens ? <Status tom="bom">Comprada</Status> : c.comprados ? <Status tom="neutro">Comprada em parte</Status> : <Status tom="neutro">Em aberto</Status>}</div></li>))}</ul>
            : <p className="suave">Peça preço a três lojas antes de fechar: a diferença entre a mais cara e a mais barata costuma pagar o trabalho.</p>}
        </section>
      </div>
    </>
  )
}
