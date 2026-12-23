import { Janela } from '@/componentes/janela'
import { FUNCOES } from '@/lib/equipe-obra'

export const ListaFuncoes = () => <datalist id="funcoes">{FUNCOES.map(([f]) => <option key={f} value={f} />)}</datalist>

export const QuemFazOQue = () => (
  <Janela botao="Quem faz o quê na obra" className="linkbotao">
    <ul className="extrato">{FUNCOES.map(([f, faz]) => <li key={f}><div><h3>{f}</h3><p className="suave pequeno">{faz}</p></div></li>)}</ul>
    <h3>Como a pessoa é paga</h3>
    <ul className="extrato">
      <li><div><h3>Por diária</h3><p className="suave pequeno">Recebe pelos dias trabalhados. Cadastre a pessoa, marque a presença e pague aqui.</p></div></li>
      <li><div><h3>Por empreita</h3><p className="suave pequeno">Combina um preço fechado pelo serviço, como “todo o reboco por R$ 9.000”. Use Nova empreita e pague conforme o serviço anda.</p></div></li>
      <li><div><h3>Com carteira assinada</h3><p className="suave pequeno">Tem salário, férias, 13º e impostos, que o contador calcula. Lance o valor que ele passar em Contas. Aqui, marque só a presença, com diária 0.</p></div></li>
    </ul>
    <p className="suave pequeno">Quem vem todo dia, com horário e ordens, pode ter direito a registro mesmo recebendo por diária. Na dúvida, pergunte ao contador antes.</p>
  </Janela>
)
