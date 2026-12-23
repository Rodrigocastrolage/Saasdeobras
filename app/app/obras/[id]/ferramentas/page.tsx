import { acertarAluguel, criarAluguel, criarFerramenta, desfazerDevolucao, devolverAluguel, editarAluguel, editarFerramenta, excluirFerramenta, mudarLugar } from '@/acoes/ferramentas'
import { BotaoConfirmar, Formulario } from '@/componentes/formulario'
import { Janela } from '@/componentes/janela'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { Cabecalho, Indicador, Status } from '@/componentes/pecas'
import { contaAluguel, custoAluguel, PERIODOS, type Periodo } from '@/lib/aluguel'
import { comEmpresa, type Linha } from '@/lib/banco'
import { data, dias, dinheiro, dinheiroCurto, hoje, plural } from '@/lib/formato'
import { listarObras } from '@/lib/obra'
import { pode } from '@/lib/permissoes'

const br = (c: number) => (c / 100).toFixed(2).replace('.', ',')
const DEVOLVIDAS = 30

const Dados = ({ e }: { e?: Linha }) => <>
  <label className="toda">Nome<input name="nome" required maxLength={120} defaultValue={e?.nome} placeholder="Betoneira 400 L" /></label>
  <label>Quantidade<input name="quantidade" inputMode="numeric" required defaultValue={e?.quantidade ?? 1} /></label>
  <label>Número ou marca<input name="identificacao" maxLength={60} defaultValue={e?.identificacao} placeholder="Opcional" /></label>
</>
const Lugar = ({ e }: { e?: Linha }) => <>
  <label>Lugar<input name="onde" maxLength={80} defaultValue={e?.onde} placeholder="Almoxarifado, 2º andar" /></label>
  <label>Com quem está<input name="responsavel" maxLength={80} defaultValue={e?.responsavel} placeholder="Nome da pessoa" /></label>
</>
const Aluguel = ({ e, hj }: { e?: Linha; hj: string }) => <>
  <label className="toda">Locadora<input name="locadora" maxLength={120} defaultValue={e?.locadora} /></label>
  <label>Valor do aluguel (R$)<input name="valor" inputMode="decimal" required defaultValue={e && br(e.valor_centavos)} /></label>
  <label>Cobrado<select name="periodo" defaultValue={e?.periodo ?? 'dia'}>{Object.entries(PERIODOS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
  <label>Retirada<input name="inicio" type="date" required defaultValue={e?.inicio ?? hj} /></label>
  <label>Devolver em<input name="devolver_em" type="date" required defaultValue={e?.devolver_em} /></label>
</>

function Prazo({ e, hj }: { e: Linha; hj: string }) {
  const falta = dias(hj, e.devolver_em)
  if (falta < 0) return <Status tom="ruim">Atrasada {plural(-falta, 'dia', 'dias')}</Status>
  return <Status tom={falta <= 2 ? 'atencao' : 'bom'}>{falta === 0 ? 'Devolver hoje' : falta === 1 ? 'Devolver amanhã' : `Devolver em ${falta} dias`}</Status>
}

export default async function Ferramentas({ params }: PropsObra) {
  const { u, obra } = await obraDaPagina((await params).id)
  const valores = pode(u, 'financeiro'), hj = hoje()
  // Para quem é de campo, preço e custo nem saem do banco.
  const { lista, locais, obras } = await comEmpresa(u, async (q) => ({
    lista: await q(`select id, nome, identificacao, quantidade, onde, responsavel, alugado, locadora, inicio, devolver_em, devolvido_em${valores ? ', valor_centavos, periodo, custo_centavos' : ''}
                      from equipamentos where obra_id = $1 and (devolvido_em is null or $2) order by devolver_em, nome, id`, [obra.id, valores]),
    locais: await q(`select * from (select l.equipamento_id, l.onde, l.responsavel, l.criado_em, o.nome as obra, p.nome as autor, row_number() over (partition by l.equipamento_id order by l.criado_em desc, l.id) as n
                      from equipamento_locais l join equipamentos e on e.id = l.equipamento_id join obras o on o.id = l.obra_id left join usuarios p on p.id = l.autor_id
                     where e.obra_id = $1 and e.devolvido_em is null) x where n <= 8 order by n`, [obra.id]),
    obras: (await listarObras(q)).filter((o) => o.id === obra.id || o.situacao !== 'concluida').map((o) => ({ id: o.id, nome: o.nome })),
  }))
  const alugadas = lista.filter((e) => e.alugado && !e.devolvido_em), proprias = lista.filter((e) => !e.alugado)
  const acertar = lista.filter((e) => e.devolvido_em && e.custo_centavos === null)
  const fechadas = lista.filter((e) => e.devolvido_em && e.custo_centavos !== null).sort((a, b) => (a.devolvido_em < b.devolvido_em ? 1 : -1)).slice(0, DEVOLVIDAS)
  const passados = Map.groupBy(locais, (l) => l.equipamento_id as string)
  const custo = (e: Linha, ate = hj) => custoAluguel(e.valor_centavos, e.periodo as Periodo, e.inicio, ate)
  const atrasadas = alugadas.filter((e) => e.devolver_em < hj).length

  const nome = (e: Linha) => <h3>{e.quantidade > 1 ? `${e.quantidade} × ` : ''}{e.nome}{e.identificacao && <span className="suave"> · {e.identificacao}</span>}</h3>
  const situacao = (e: Linha) => <p className="pequeno">{e.onde || e.responsavel ? [e.onde, e.responsavel && `com ${e.responsavel}`].filter(Boolean).join(', ') : 'Lugar não informado'}</p>
  const mudar = (e: Linha) => (
    <Janela botao="Mudar lugar" titulo={e.nome} className="linkbotao">
      <Formulario acao={mudarLugar} botao="Salvar lugar">
        <input type="hidden" name="equipamento_id" value={e.id} />
        {e.alugado || obras.length < 2 ? <input type="hidden" name="obra_id" value={obra.id} />
          : <label>Obra<select name="obra_id" defaultValue={obra.id}>{obras.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}</select></label>}
        <div className="campos"><Lugar e={e} /></div>
      </Formulario>
      <h3>Onde já esteve</h3>
      <ul className="lista pequeno">{(passados.get(e.id) ?? []).map((l) => (
        <li key={l.n}><strong>{[l.onde || 'Lugar não informado', l.responsavel && `com ${l.responsavel}`].filter(Boolean).join(', ')}</strong>
          <div className="suave">{[new Date(l.criado_em).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }), l.obra !== obra.nome && l.obra, l.autor && `anotado por ${l.autor}`].filter(Boolean).join(' · ')}</div></li>))}</ul>
    </Janela>)
  const excluir = (e: Linha) => <BotaoConfirmar acao={excluirFerramenta} campos={{ equipamento_id: e.id }} texto="Excluir" pergunta={`Excluir ${e.nome} da lista?`} />

  return (
    <>
      <Cabecalho titulo="Ferramentas" sub={obra.nome}>
        {valores && <Janela botao="Adicionar da empresa" titulo="Ferramenta da empresa" tipo="discreto">
          <Formulario acao={criarFerramenta} botao="Adicionar" limpar><input type="hidden" name="obra_id" value={obra.id} /><div className="campos"><Dados /><Lugar /></div></Formulario>
        </Janela>}
        {valores && <Janela botao="Novo aluguel">
          <Formulario acao={criarAluguel} botao="Lançar aluguel" limpar><input type="hidden" name="obra_id" value={obra.id} /><div className="campos"><Dados /><Aluguel hj={hj} /><Lugar /></div>
            <p className="suave pequeno">O gasto só é lançado no acerto, depois da devolução. Se você já paga por mês em Contas, continue assim.</p></Formulario>
        </Janela>}
      </Cabecalho>

      {alugadas.length > 0 && <div className="indicadores menor">
        <Indicador rotulo="Alugadas agora" valor={alugadas.length} />
        <Indicador rotulo="Devolução atrasada" valor={atrasadas} tom={atrasadas ? 'ruim' : undefined} />
        {valores && <Indicador rotulo="Aluguel até hoje" valor={dinheiroCurto(alugadas.reduce((s, e) => s + custo(e), 0))}><p className="suave pequeno">estimado</p></Indicador>}
      </div>}

      {acertar.length > 0 && <section className="folha"><h2>Falta acertar</h2>
        <ul className="extrato">{acertar.map((e) => (
          <li key={e.id}><div>{nome(e)}<p className="suave pequeno">{[e.locadora, `${data(e.inicio)} a ${data(e.devolvido_em)}`].filter(Boolean).join(' · ')}</p></div>
            <div className="dir"><span className="mono">{dinheiro(custo(e, e.devolvido_em))}</span>
              <div className="acoes fim">
                <Janela botao="Acertar" titulo={`Acertar ${e.nome}`} className="linkbotao">
                  <p>Pela conta do sistema: <strong>{dinheiro(custo(e, e.devolvido_em))}</strong> ({contaAluguel(e.periodo as Periodo, e.inicio, e.devolvido_em)} de {dinheiro(e.valor_centavos)}). Confira com a locadora.</p>
                  <Formulario acao={acertarAluguel} botao="Acertar"><input type="hidden" name="equipamento_id" value={e.id} />
                    <label>Valor cobrado (R$)<input name="valor" inputMode="decimal" required defaultValue={br(custo(e, e.devolvido_em))} /></label>
                    <label>Como lançar<select name="como" required defaultValue=""><option value="" disabled>Escolha</option><option value="dinheiro">Já paguei: lançar em Dinheiro</option><option value="contas">Vou pagar: lançar em Contas</option><option value="ja_lancado">Já está lançado: não lançar de novo</option></select></label>
                    <label>Data do pagamento ou do vencimento<input name="data" type="date" required defaultValue={hj} /></label></Formulario>
                </Janela>
                <BotaoConfirmar acao={desfazerDevolucao} campos={{ equipamento_id: e.id }} texto="Desfazer" pergunta={`${e.nome} ainda não foi devolvido?`} />
              </div></div></li>))}</ul>
      </section>}

      {alugadas.length > 0 && <section className="folha"><h2>Alugadas</h2>
        <ul className="extrato">{alugadas.map((e) => (
          <li key={e.id}><div>{nome(e)}{situacao(e)}
            <p className="suave pequeno">{[e.locadora, `devolver em ${data(e.devolver_em)}`].filter(Boolean).join(' · ')}</p>
            {valores && <p className="suave pequeno num">{dinheiro(e.valor_centavos)} {PERIODOS[e.periodo as Periodo]} · {e.inicio > hj ? `retirada em ${data(e.inicio)}` : `${dinheiro(custo(e))} até hoje`}</p>}</div>
            <div className="dir"><Prazo e={e} hj={hj} />
              <div className="acoes fim">
                {e.inicio <= hj && <Janela botao="Devolver" titulo={`Devolver ${e.nome}`} className="linkbotao">
                  <Formulario acao={devolverAluguel} botao="Registrar devolução"><input type="hidden" name="equipamento_id" value={e.id} />
                    <label>Data da devolução<input name="data" type="date" required defaultValue={hj} min={e.inicio} max={hj} /></label>
                    <p className="suave pequeno">Guarde o recibo da locadora.{valores ? ' Depois, acerte o valor cobrado.' : ''}</p></Formulario>
                </Janela>}
                {mudar(e)}
                {valores && <Janela botao="Editar" titulo={`Editar ${e.nome}`} className="linkbotao">
                  <Formulario acao={editarAluguel} botao="Salvar"><input type="hidden" name="equipamento_id" value={e.id} /><div className="campos"><Dados e={e} /><Aluguel e={e} hj={hj} /></div></Formulario>
                  <div>{excluir(e)}</div>
                </Janela>}
              </div></div></li>))}</ul>
      </section>}

      {proprias.length > 0 && <section className="folha"><h2>Da empresa</h2>
        <ul className="extrato">{proprias.map((e) => (
          <li key={e.id}><div>{nome(e)}{situacao(e)}</div>
            <div className="dir"><div className="acoes fim">{mudar(e)}
              {valores && <Janela botao="Editar" titulo={`Editar ${e.nome}`} className="linkbotao">
                <Formulario acao={editarFerramenta} botao="Salvar"><input type="hidden" name="equipamento_id" value={e.id} /><div className="campos"><Dados e={e} /></div></Formulario>
                <div>{excluir(e)}</div>
              </Janela>}</div></div></li>))}</ul>
      </section>}

      {!alugadas.length && !proprias.length && <section className="folha"><h2>Nenhuma ferramenta nesta obra</h2>
        <p className="suave">{valores ? 'Lance o que está alugado para receber o aviso antes de devolver, e as ferramentas da empresa para saber com quem cada uma está.' : 'O escritório ainda não lançou ferramentas nesta obra.'}</p></section>}

      {fechadas.length > 0 && <section className="folha"><h2>Devolvidas</h2>
        <ul className="extrato">{fechadas.map((e) => (
          <li key={e.id}><div>{nome(e)}<p className="suave pequeno">{[e.locadora, `${data(e.inicio)} a ${data(e.devolvido_em)}`].filter(Boolean).join(' · ')}</p></div>
            <div className="dir"><span className="mono">{dinheiro(e.custo_centavos)}</span><div>{excluir(e)}</div></div></li>))}</ul>
      </section>}
    </>
  )
}
