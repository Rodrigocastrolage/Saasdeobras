import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Marca, Avanco, ListaDicas } from '@/componentes/pecas'
import { usuarioAtual } from '@/lib/sessao'

const PARTES = [
  ['Previsão de entrega', 'O sistema mede o ritmo real das últimas semanas e diz em que dia a obra acaba, quantos dias atrasa e quanto precisa andar por semana para cumprir o prazo.'],
  ['Material na medida', 'O que foi comprado, usado e perdido, quanto tem no estoque, quantos dias ele dura e quanto falta comprar até o fim. A calculadora transforma medida de parede em saco de cimento.'],
  ['Dinheiro da obra', 'O que entrou, o que saiu, quanto resta no caixa e quanto a obra vai custar no final se continuar como está.'],
  ['Diário de obra', 'Tempo, equipe, serviço do dia, ocorrências e fotos, preenchido no celular em um minuto. Quem é de campo lança sem ver valores.'],
  ['Assistente com IA', 'Pergunte em português: “onde dá para economizar?”, “quanto cimento falta?”. Ele responde com os números da sua obra.'],
]

export default async function Inicio() {
  if (await usuarioAtual()) redirect('/app')
  return (
    <div className="site">
      <header><Marca /><Link className="botao discreto" href="/entrar">Entrar</Link></header>
      <main>
        <section className="abertura">
          <div>
            <h1>Saiba hoje quando a obra acaba e quanto vai custar</h1>
            <p>Diário, material e gasto em um lugar só, para engenheiros e empreiteiras. O sistema mostra o atraso e o desperdício enquanto ainda dá para corrigir.</p>
            <Link className="botao" href="/cadastro">Criar conta</Link>
          </div>
          <div className="placa" aria-label="Exemplo de painel de uma obra fictícia" role="figure">
            <header><h2>Casa térrea 140 m²</h2><p>Obra de exemplo</p></header>
            <dl><div><dt>Entrega combinada</dt><dd>15/08/2027</dd></div><div><dt>No ritmo atual</dt><dd>06/10/2027</dd></div></dl>
            <div className="corpo">
              <Avanco real={38} planejado={49} />
              <ListaDicas dicas={[
                { nivel: 'urgente', titulo: 'Bloco 14×19×39 acaba em 2 dias', detalhe: 'Ainda faltam comprar 3.100 un.' },
                { nivel: 'oportunidade', titulo: 'Você já pagou menos em Cimento 50 kg', detalhe: 'R$ 43 na última compra, R$ 37 na primeira.', economia_centavos: 57000 },
              ]} />
            </div>
          </div>
        </section>
        <ul className="partes">{PARTES.map(([t, d]) => <li key={t}><h2>{t}</h2><p>{d}</p></li>)}</ul>
        <section className="fecho">
          <h2>Comece com uma obra de exemplo</h2>
          <p className="suave">Ao criar a conta, você pode abrir uma obra já preenchida e ver tudo funcionando antes de cadastrar a sua.</p>
          <Link className="botao" href="/cadastro">Criar conta</Link>
        </section>
      </main>
    </div>
  )
}
