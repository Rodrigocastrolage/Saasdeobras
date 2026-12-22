import { excluirDiario, salvarDiario } from '@/acoes/obras'
import { BotaoConfirmar, Formulario } from '@/componentes/formulario'
import { EnviarFotos } from '@/componentes/fotos'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { Cabecalho, Status } from '@/componentes/pecas'
import { comEmpresa } from '@/lib/banco'
import { data, hoje, plural, quantidade } from '@/lib/formato'
import { CLIMAS } from '@/lib/obra'

const clima = (c: string) => CLIMAS[c as keyof typeof CLIMAS]
const opcoes = Object.entries(CLIMAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)

export default async function Diario({ params }: PropsObra) {
  const { u, obra } = await obraDaPagina((await params).id)
  const dia = hoje()
  const { registros, baixas } = await comEmpresa(u, async (q) => ({
    registros: await q(
      `select d.*, p.nome as autor, array(select f.id::text from fotos f where f.diario_id = d.id order by f.criado_em) as fotos
         from diarios d left join usuarios p on p.id = d.autor_id where d.obra_id = $1 order by d.data desc limit 60`, [obra.id]),
    baixas: await q(
      `select v.data, m.nome, m.unidade, sum(v.quantidade) as total from movimentos v join materiais m on m.id = v.material_id
        where v.obra_id = $1 and v.tipo = 'consumo' and v.data in (select data from diarios where obra_id = $1 order by data desc limit 60) group by 1, 2, 3 order by 2`, [obra.id]),
  }))
  return (
    <>
      <Cabecalho titulo="Diário de obra" sub={`${data(dia)} · ${obra.nome}`} />
      <div className="duas inverso">
        <section className="folha"><h2>Registrar o dia</h2>
          <Formulario acao={salvarDiario} botao="Salvar o dia" tipo="cheio" limpar>
            <input type="hidden" name="obra_id" value={obra.id} />
            <div className="campos">
              <label>Data<input name="data" type="date" required defaultValue={dia} max={dia} /></label>
              <label>Pessoas na obra<input name="equipe" inputMode="numeric" required /></label>
              <label>Clima de manhã<select name="clima_manha">{opcoes}</select></label>
              <label>Clima à tarde<select name="clima_tarde">{opcoes}</select></label>
            </div>
            <label>Serviços do dia<textarea name="atividades" required maxLength={4000} /></label>
            <label>Ocorrência<textarea name="ocorrencias" maxLength={4000} placeholder="Atraso de entrega, acidente, visita, mudança pedida pelo cliente" /></label>
            <label className="caixa"><input type="checkbox" name="parado" />Não deu para trabalhar</label>
            <p className="suave pequeno">As fotos entram no registro, depois de salvar.</p>
          </Formulario>
        </section>
        {registros.length ? <ul className="dias">{registros.map((d) => {
          const usos = baixas.filter((b) => b.data === d.data)
          return (
            <li key={d.id} className="folha dia">
              <div className="linha"><h2 className="num">{data(d.data)}</h2>{!d.praticavel && <Status tom="ruim">Sem condição de trabalho</Status>}</div>
              <div className="ficha">
                <div><p className="rotulo">Clima</p><p><strong>{d.clima_manha === d.clima_tarde ? clima(d.clima_manha) : `${clima(d.clima_manha)}, depois ${clima(d.clima_tarde).toLowerCase()}`}</strong></p></div>
                <div><p className="rotulo">Equipe</p><p><strong>{plural(d.equipe, 'pessoa', 'pessoas')}</strong></p></div>
                <div className="toda"><p className="rotulo">Serviços do dia</p><p>{d.atividades}</p></div>
                {d.ocorrencias && <div className="toda ocorrencia"><p className="rotulo">Ocorrência</p><p>{d.ocorrencias}</p></div>}
                {usos.length > 0 && <div className="toda"><p className="rotulo">Baixa de material</p>{usos.map((b) => <p key={b.nome + b.unidade} className="linha"><span>{b.nome}</span><strong>{quantidade(b.total, b.unidade)}</strong></p>)}</div>}
              </div>
              <div className="formulario junto"><p className="rotulo">Fotos do dia</p>
                <div className="fotos">{d.fotos.map((f: string, i: number) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <a key={f} href={`/api/fotos/${f}`} target="_blank" rel="noreferrer"><img src={`/api/fotos/${f}`} alt={`Foto ${i + 1} de ${data(d.data)}`} loading="lazy" /></a>))}
                  <EnviarFotos diarioId={d.id} rotulo={`Adicionar fotos de ${data(d.data)}`} /></div></div>
              <div className="linha"><span className="suave pequeno">{d.autor && `Registrado por ${d.autor}`}</span>
                {(u.papel !== 'campo' || d.autor_id === u.id) && <BotaoConfirmar acao={excluirDiario} campos={{ diario_id: d.id }} texto="Excluir registro" pergunta={`Excluir o diário de ${data(d.data)} e as fotos dele?`} />}</div>
            </li>)
        })}</ul> : <section className="folha"><h2>Nenhum dia registrado</h2><p className="suave">O diário serve de prova de prazo e de chuva: vale preencher todo dia.</p></section>}
      </div>
    </>
  )
}
