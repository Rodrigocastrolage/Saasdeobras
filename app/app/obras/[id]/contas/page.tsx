import { criarConta, excluirConta, quitarConta, reabrirConta } from '@/acoes/gestao'
import { BotaoConfirmar, Formulario } from '@/componentes/formulario'
import { Janela } from '@/componentes/janela'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { Alertas, Cabecalho, Indicador, Status } from '@/componentes/pecas'
import { contasAbertas } from '@/lib/avisos'
import { comEmpresa, type Linha } from '@/lib/banco'
import { avisosDeContas, INTERVALOS, preverCaixa } from '@/lib/contas'
import { data, dias, dinheiro, dinheiroCurto, hoje, plural, somarDias } from '@/lib/formato'
import { CATEGORIAS } from '@/lib/obra'
import { exigir } from '@/lib/sessao'

const br = (c: number) => (c / 100).toFixed(2).replace('.', ',')

export default async function Contas({ params }: PropsObra) {
  await exigir('financeiro')
  const { u, obra } = await obraDaPagina((await params).id)
  const dia = hoje()
  const { abertas, detalhes, pagas, caixa } = await comEmpresa(u, async (q) => ({
    abertas: await contasAbertas(q, obra.id),
    detalhes: await q('select * from contas where obra_id = $1 and pago_em is null order by vencimento, criado_em, parcela limit 200', [obra.id]),
    pagas: await q('select c.*, coalesce(l.valor_centavos, c.valor_centavos) as pago from contas c left join lancamentos l on l.id = c.lancamento_id where c.obra_id = $1 and c.pago_em is not null order by c.pago_em desc, c.criado_em desc limit 30', [obra.id]),
    caixa: (await q(
      `select coalesce(sum(valor_centavos) filter (where tipo = 'aporte'), 0)::bigint as entrou,
              (coalesce(sum(valor_centavos) filter (where tipo = 'gasto'), 0) + (select coalesce(sum(total_centavos), 0) from movimentos where obra_id = $1))::bigint as saiu from lancamentos where obra_id = $1`, [obra.id]))[0],
  }))
  const saldo = caixa.entrou - caixa.saiu, em30 = somarDias(dia, 30)
  const soma = (tipo: string) => abertas.filter((c) => c.tipo === tipo && c.vencimento <= em30).reduce((s, c) => s + c.valor_centavos, 0)
  const previsao = preverCaixa(saldo, abertas, dia)
  const avisos = avisosDeContas(abertas, dia, caixa.entrou > 0 ? saldo : null)
  const grupos = [
    ['Vencidas', (c: Linha) => c.vencimento < dia], ['Próximos 7 dias', (c: Linha) => c.vencimento >= dia && c.vencimento <= somarDias(dia, 7)],
    ['Até 30 dias', (c: Linha) => c.vencimento > somarDias(dia, 7) && c.vencimento <= em30], ['Mais para frente', (c: Linha) => c.vencimento > em30],
  ] as const

  const item = (c: Linha) => (
    <li key={c.id}>
      <div><h3>{c.descricao}{c.parcelas > 1 && ` (${c.parcela}/${c.parcelas})`}</h3>
        <p className="suave pequeno">{[c.tipo === 'pagar' ? 'A pagar' : 'A receber', c.pessoa, c.ja_lancado && 'compra já lançada'].filter(Boolean).join(' · ')}</p>
        {c.pago_em ? <p className="suave pequeno">{c.tipo === 'pagar' ? 'Paga' : 'Recebida'} em {data(c.pago_em)}</p>
          : c.vencimento < dia ? <Status tom="ruim">Venceu em {data(c.vencimento)}, há {plural(dias(c.vencimento, dia), 'dia', 'dias')}</Status>
          : <p className="pequeno num">Vence {c.vencimento === dia ? 'hoje' : `em ${data(c.vencimento)}`}</p>}</div>
      <div className="dir"><span className={`mono ${c.tipo === 'receber' ? 't-bom' : ''}`}>{c.tipo === 'receber' ? '+ ' : '− '}{dinheiro(c.pago ?? c.valor_centavos)}</span>
        <div className="acoes fim">{c.pago_em
          ? <BotaoConfirmar acao={reabrirConta} campos={{ conta_id: c.id }} texto="Desfazer" pergunta={`Desfazer? A conta volta a ficar em aberto${c.lancamento_id ? ' e o lançamento sai de Dinheiro' : ''}.`} />
          : <>
            <Janela botao={c.tipo === 'pagar' ? 'Paguei' : 'Recebi'} titulo={c.descricao} className="linkbotao">
              <Formulario acao={quitarConta} botao={c.tipo === 'pagar' ? 'Confirmar pagamento' : 'Confirmar recebimento'}>
                <input type="hidden" name="conta_id" value={c.id} />
                <div className="campos">
                  {!c.ja_lancado && <label>Valor (R$)<input name="valor" inputMode="decimal" required defaultValue={br(c.valor_centavos)} /></label>}
                  <label>Data<input name="data" type="date" required defaultValue={dia} max={dia} /></label>
                </div>
                <p className="suave pequeno">{c.ja_lancado ? 'O gasto já existe como compra de material. Aqui só o boleto muda para pago.' : 'Entra em Dinheiro com esse valor. Se teve juros ou desconto, corrija aqui.'}</p>
              </Formulario>
            </Janela>
            <BotaoConfirmar acao={excluirConta} campos={{ conta_id: c.id, seguintes: 'nao' }} texto="Excluir" pergunta={`Excluir "${c.descricao}"${c.parcelas > 1 ? `, parcela ${c.parcela}` : ''}?`} />
            {c.parcelas > c.parcela && <BotaoConfirmar acao={excluirConta} campos={{ conta_id: c.id, seguintes: 'sim' }} texto="Excluir esta e as próximas" pergunta={`Excluir a parcela ${c.parcela} e as próximas em aberto de "${c.descricao}"?`} />}
          </>}</div></div>
    </li>)

  return (
    <>
      <Cabecalho titulo="Contas a pagar e a receber" sub={obra.nome}>
        <Janela botao="Nova conta">
          <Formulario acao={criarConta} botao="Lançar" limpar>
            <input type="hidden" name="obra_id" value={obra.id} />
            <div className="campos">
              <label>Tipo<select name="tipo"><option value="pagar">A pagar</option><option value="receber">A receber</option></select></label>
              <label>Categoria do gasto<select name="categoria" defaultValue="outros">{Object.entries(CATEGORIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label className="toda">Descrição<input name="descricao" required maxLength={160} placeholder="Aluguel do andaime" /></label>
              <label className="toda">De quem ou para quem (opcional)<input name="pessoa" maxLength={120} /></label>
              <label>Valor de cada parcela (R$)<input name="valor" inputMode="decimal" required /></label>
              <label>Vencimento<input name="vencimento" type="date" required defaultValue={dia} /></label>
              <label>Parcelas<input name="parcelas" inputMode="numeric" required defaultValue="1" /></label>
              <label>Repete<select name="intervalo">{Object.entries(INTERVALOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            </div>
            <label className="caixa"><input type="checkbox" name="ja_lancado" />É boleto de uma compra que já lancei em Materiais (não soma de novo)</label>
          </Formulario>
        </Janela>
      </Cabecalho>

      <div className="indicadores menor">
        <Indicador rotulo="A pagar em 30 dias" valor={dinheiroCurto(soma('pagar'))} />
        <Indicador rotulo="A receber em 30 dias" valor={dinheiroCurto(soma('receber'))} tom={soma('receber') ? 'bom' : undefined} />
        {caixa.entrou > 0 && <><Indicador rotulo="Caixa hoje" valor={dinheiroCurto(saldo)} tom={saldo < 0 ? 'ruim' : undefined} />
          <Indicador rotulo="Caixa previsto em 30 dias" valor={dinheiroCurto(previsao.final)} tom={previsao.final < 0 ? 'ruim' : undefined} /></>}
      </div>
      {avisos.length > 0 && <section className="folha"><h2>Precisa de atenção</h2><Alertas dicas={avisos} /></section>}

      {!detalhes.length && <section className="folha"><h2>Nenhuma conta em aberto</h2><p className="suave">Lance boletos, parcelas do cliente e aluguéis para saber o que vence na semana e se vai faltar dinheiro.</p></section>}
      {grupos.map(([titulo, serve]) => {
        const l = detalhes.filter(serve)
        return l.length > 0 && <section key={titulo} className="folha"><h2>{titulo}</h2><ul className="extrato">{l.map(item)}</ul></section>
      })}
      {abertas.length > detalhes.length && <p className="suave pequeno">Mostrando as {detalhes.length} contas que vencem primeiro, de {abertas.length}.</p>}
      {pagas.length > 0 && <section className="folha"><h2>Quitadas</h2><ul className="extrato">{pagas.map(item)}</ul></section>}
      {caixa.entrou > 0 && <p className="suave pequeno">O caixa previsto não conta recebimento atrasado, e o boleto de compra já lançada não sai duas vezes.</p>}
    </>
  )
}
