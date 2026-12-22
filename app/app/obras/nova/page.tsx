import type { Metadata } from 'next'
import { criarObra } from '@/acoes/obras'
import { CamposObra } from '@/componentes/campos-obra'
import { Formulario } from '@/componentes/formulario'
import { Cabecalho } from '@/componentes/pecas'
import { exigir } from '@/lib/sessao'

export const metadata: Metadata = { title: 'Cadastrar obra' }

export default async function Nova() {
  await exigir('obras')
  return (
    <>
      <Cabecalho titulo="Cadastrar obra" />
      <section className="folha">
        <Formulario acao={criarObra} botao="Cadastrar obra">
          <CamposObra />
          <label className="caixa"><input type="checkbox" name="etapas_padrao" defaultChecked />Criar as etapas mais comuns (fundação, estrutura, alvenaria…), distribuídas no prazo</label>
        </Formulario>
      </section>
    </>
  )
}
