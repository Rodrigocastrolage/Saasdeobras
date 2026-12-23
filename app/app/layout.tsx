import Link from 'next/link'
import { sair } from '@/acoes/conta'
import { Sair } from '@/componentes/avisos'
import { Fila } from '@/componentes/fila'
import { Navegacao } from '@/componentes/navegacao'
import { Rolagem } from '@/componentes/rolagem'
import { Marca } from '@/componentes/pecas'
import { comEmpresa } from '@/lib/banco'
import { listarObras } from '@/lib/obra'
import { PAPEIS, pode } from '@/lib/permissoes'
import { exigir } from '@/lib/sessao'

export default async function Casca({ children }: { children: React.ReactNode }) {
  const u = await exigir()
  // Só o nome: é o que fica no aparelho para registrar o diário sem internet.
  const obras = (await comEmpresa(u, listarObras)).filter((o) => o.situacao !== 'concluida').map((o) => ({ id: o.id, nome: o.nome }))
  const partes = u.nome.split(/\s+/)
  const iniciais = ((partes[0]?.[0] ?? '') + (partes.length > 1 ? partes.at(-1)![0] : '')).toUpperCase()
  const acesso = { financeiro: pode(u, 'financeiro'), edita: pode(u, 'obras'), equipe: pode(u, 'equipe') }
  return (
    <div className="casca">
      <div className="lateral">
        <Marca href="/app" />
        <Navegacao lugar="lateral" {...acesso} />
        <div className="pessoa">
          <Link href="/app/conta" title="Conta"><span className="avatar" aria-hidden="true">{iniciais}</span><span><strong>{u.nome}</strong><small>{PAPEIS[u.papel].nome} · {u.empresa}</small></span></Link>
          <Sair acao={sair} className="linkbotao" />
        </div>
      </div>
      <Rolagem><Link className="perfil" href="/app/conta" aria-label="Conta">{u.papel === 'campo' ? <span className="etiqueta">Campo</span> : <span className="avatar">{iniciais}</span>}</Link><Fila usuario={u.id} obras={obras} />{children}</Rolagem>
      <Navegacao lugar="inferior" {...acesso} />
    </div>
  )
}
