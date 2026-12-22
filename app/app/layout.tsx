import { sair } from '@/acoes/conta'
import { Navegacao } from '@/componentes/navegacao'
import { Marca } from '@/componentes/pecas'
import { PAPEIS, pode } from '@/lib/permissoes'
import { exigir } from '@/lib/sessao'

export default async function Casca({ children }: { children: React.ReactNode }) {
  const u = await exigir()
  const itens: [string, string][] = [['/app', 'Obras'], ['/app/calculadora', 'Calculadora'], ['/app/assistente', 'Assistente']]
  if (pode(u, 'equipe')) itens.push(['/app/equipe', 'Equipe'])
  itens.push(['/app/conta', 'Conta'])
  return (
    <div className="casca">
      <div className="lateral">
        <Marca href="/app" />
        <Navegacao className="menu" rotulo="Principal" itens={itens} />
        <footer>
          <p>{u.nome}</p><p>{u.empresa}, {PAPEIS[u.papel].nome.toLowerCase()}</p>
          <form action={sair}><button className="linkbotao">Sair</button></form>
        </footer>
      </div>
      <main className="conteudo">{children}</main>
    </div>
  )
}
