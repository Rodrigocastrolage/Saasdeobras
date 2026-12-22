import { excluirDiario, salvarDiario } from '@/acoes/obras'
import { BotaoConfirmar, Formulario } from '@/componentes/formulario'
import { EnviarFotos } from '@/componentes/fotos'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { comEmpresa } from '@/lib/banco'
import { data, hoje, plural } from '@/lib/formato'
import { CLIMAS } from '@/lib/obra'

const clima = (c: string) => CLIMAS[c as keyof typeof CLIMAS]
const opcoes = Object.entries(CLIMAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)

export default async function Diario({ params }: PropsObra) {
  const { u, obra } = await obraDaPagina((await params).id)
  const dia = hoje()
  const registros = await comEmpresa(u, (q) => q(
    `select d.*, p.nome as autor, array(select f.id::text from fotos f where f.diario_id = d.id order by f.criado_em) as fotos
       from diarios d left join usuarios p on p.id = d.autor_id where d.obra_id = $1 order by d.data desc limit 60`, [obra.id]))
  return (
    <div className="duas">
      <section className="folha"><h2>Registros</h2>
        {registros.length ? <ul>{registros.map((d) => (
          <li key={d.id} className="dia">
            <div className="topo" style={{ alignItems: 'center' }}><h3 className="num">{data(d.data)}</h3>{!d.praticavel && <span className="selo ruim">Sem condição de trabalho</span>}</div>
            <p className="suave pequeno">Manhã: {clima(d.clima_manha).toLowerCase()}. Tarde: {clima(d.clima_tarde).toLowerCase()}. {plural(d.equipe, 'pessoa', 'pessoas')} na obra.{d.autor && ` Por ${d.autor}.`}</p>
            <p>{d.atividades}</p>
            {d.ocorrencias && <p><strong>Ocorrências:</strong> {d.ocorrencias}</p>}
            {d.fotos.length > 0 && <div className="fotos">{d.fotos.map((f: string, i: number) => (
              // eslint-disable-next-line @next/next/no-img-element
              <a key={f} href={`/api/fotos/${f}`} target="_blank" rel="noreferrer"><img src={`/api/fotos/${f}`} alt={`Foto ${i + 1} de ${data(d.data)}`} loading="lazy" /></a>))}</div>}
            <EnviarFotos diarioId={d.id} rotulo={`Adicionar fotos de ${data(d.data)}`} />
            {(u.papel !== 'campo' || d.autor_id === u.id) && <div><BotaoConfirmar acao={excluirDiario} campos={{ diario_id: d.id }} texto="Excluir registro" pergunta={`Excluir o diário de ${data(d.data)} e as fotos dele?`} /></div>}
          </li>))}</ul> : <p className="suave">Nenhum dia registrado. O diário serve de prova de prazo e de chuva: vale preencher todo dia.</p>}
      </section>
      <section className="folha" style={{ order: -1 }}><h2>Registrar o dia</h2>
        <Formulario acao={salvarDiario} botao="Salvar diário" limpar>
          <input type="hidden" name="obra_id" value={obra.id} />
          <div className="campos">
            <label>Data<input name="data" type="date" required defaultValue={dia} max={dia} /></label>
            <label>Pessoas na obra<input name="equipe" inputMode="numeric" required /></label>
            <label>Manhã<select name="clima_manha">{opcoes}</select></label>
            <label>Tarde<select name="clima_tarde">{opcoes}</select></label>
          </div>
          <label>O que foi feito<textarea name="atividades" required maxLength={4000} /></label>
          <label>Ocorrências<textarea name="ocorrencias" maxLength={4000} placeholder="Atraso de entrega, acidente, visita, mudança pedida pelo cliente" /></label>
          <label className="caixa"><input type="checkbox" name="parado" />Não deu para trabalhar</label>
        </Formulario>
      </section>
    </div>
  )
}
