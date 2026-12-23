import Link from 'next/link'
import { editarObra, excluirObra } from '@/acoes/obras'
import { CamposObra } from '@/componentes/campos-obra'
import { Formulario } from '@/componentes/formulario'
import { obraDaPagina, type PropsObra } from '@/componentes/pagina-obra'
import { Cabecalho } from '@/componentes/pecas'
import { SITUACOES } from '@/lib/obra'
import { pode } from '@/lib/permissoes'
import { exigir } from '@/lib/sessao'

export default async function Ajustes({ params }: PropsObra) {
  await exigir('obras')
  const { u, obra } = await obraDaPagina((await params).id)
  return (
    <>
      <Cabecalho titulo="Ajustes da obra" sub={obra.nome} />
      <section className="folha"><h2>Dados da obra</h2>
        <Formulario acao={editarObra} botao="Salvar">
          <input type="hidden" name="obra_id" value={obra.id} />
          <CamposObra obra={obra} />
          <label>Situação<select name="situacao" defaultValue={obra.situacao}>{Object.entries(SITUACOES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="caixa"><input type="checkbox" name="mover_etapas" defaultChecked />Se o prazo mudar, ajustar as datas das etapas na mesma proporção</label>
        </Formulario>
      </section>
      {pode(u, 'excluirObra') && <section className="folha"><h2>Excluir obra</h2>
        <p className="suave">Apaga também materiais, lançamentos, diário, fotos e as ferramentas que estão nela. Ferramenta da empresa que vai continuar em uso: mude de obra antes. Não tem volta: se quiser guardar os números, baixe antes a <Link href="/app/conta#copia">cópia dos dados</Link>.</p>
        <Formulario acao={excluirObra} botao="Excluir obra" tipo="perigo">
          <input type="hidden" name="obra_id" value={obra.id} />
          <label>Digite o nome da obra para confirmar<input name="confirmacao" required autoComplete="off" placeholder={obra.nome} /></label>
        </Formulario>
      </section>}
    </>
  )
}
