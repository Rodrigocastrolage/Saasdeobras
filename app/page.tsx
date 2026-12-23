import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Icone, type NomeIcone } from '@/componentes/icones'
import { Alertas, Indicador, Marca, Status } from '@/componentes/pecas'
import { LinksTextos } from '@/componentes/textos'
import { cadastroAberto } from '@/lib/cadastro'
import { usuarioAtual } from '@/lib/sessao'

const PARTES: [NomeIcone, string, string][] = [
  ['entrega', 'Previsão de entrega', 'O sistema mede o ritmo real das últimas semanas e diz em que dia a obra acaba, quantos dias atrasa e quanto precisa andar por semana para cumprir o prazo.'],
  ['materiais', 'Materiais', 'O que foi comprado, usado e perdido, quantos dias o estoque dura e quanto falta comprar até o fim.'],
  ['dinheiro', 'Dinheiro', 'O que entrou, o que saiu, quanto resta no caixa e quanto a obra vai custar no final se continuar como está.'],
  ['diario', 'Diário de obra', 'Clima, equipe, serviços, ocorrências e fotos, preenchido no celular em um minuto. O acesso de campo não mostra valores.'],
  ['calculadora', 'Calculadora', 'Digite a medida da parede ou da laje e receba a quantidade de cimento, bloco, areia e brita.'],
  ['assistente', 'Assistente com IA', 'Pergunte em português: “onde dá para economizar?”, “quanto cimento falta?”. Ele responde com os números da sua obra.'],
]

export default async function Inicio() {
  if (await usuarioAtual()) redirect('/app')
  const aberto = cadastroAberto()
  return (
    <div className="site">
      <header><Marca /><Link className="botao discreto" href="/entrar">Entrar</Link></header>
      <main>
        <section className="abertura">
          <div>
            <h1>A obra atrasou? Saiba antes.</h1>
            <p>Diário, material e dinheiro em um lugar só. Veja o problema enquanto ainda dá para corrigir.</p>
            <Link className="botao" href={aberto ? '/cadastro' : '/entrar'}>{aberto ? 'Criar conta' : 'Entrar'}</Link>
          </div>
          <figure aria-label="Exemplo de painel de uma obra fictícia">
            <div className="indicadores menor">
              <Indicador rotulo="Previsão de entrega" valor="06/10/2027"><Status tom="ruim">52 dias de atraso</Status></Indicador>
              <Indicador rotulo="Custo final projetado" valor="R$ 412.000"><Status tom="atencao">8% acima do orçado</Status></Indicador>
            </div>
            <div className="folha"><h2>Precisa de atenção</h2>
              <Alertas dicas={[
                { chave: 'a', nivel: 'urgente', titulo: 'Bloco 14×19×39 acaba em 2 dias', detalhe: 'Falta comprar 3.100 un.' },
                { chave: 'b', nivel: 'atencao', titulo: 'Cimento 14% além do previsto', detalhe: 'Confira traço, espessura e sobra no fim do dia.' },
              ]} />
            </div>
            <figcaption className="suave pequeno">Exemplo com dados fictícios.</figcaption>
          </figure>
        </section>
        <ul className="modulos">{PARTES.map(([i, t, d]) => <li key={t} className="folha"><span className="t-marca"><Icone nome={i} tamanho={24} /></span><h2>{t}</h2><p>{d}</p></li>)}</ul>
        {aberto && <section className="fecho">
          <div><h2>Comece com uma obra de exemplo</h2><p>Ao criar a conta, você pode abrir uma obra já preenchida e ver tudo funcionando antes de cadastrar a sua.</p></div>
          <Link className="botao" href="/cadastro">Criar conta</Link>
        </section>}
      </main>
      <footer className="pe"><LinksTextos /></footer>
    </div>
  )
}
