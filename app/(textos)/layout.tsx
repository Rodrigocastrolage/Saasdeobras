import Link from 'next/link'
import { Marca } from '@/componentes/pecas'
import { LinksTextos } from '@/componentes/textos'

export default function Textos({ children }: { children: React.ReactNode }) {
  return (
    <div className="site">
      <header><Marca /><Link className="botao discreto" href="/entrar">Entrar</Link></header>
      <main className="leitura">{children}</main>
      <footer className="pe"><LinksTextos /></footer>
    </div>
  )
}
