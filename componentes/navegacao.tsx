'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

export function Navegacao({ itens, className, rotulo }: { itens: [string, string][]; className: string; rotulo: string }) {
  const atual = usePathname()
  // O destino mais específico ganha: "/app" não acende dentro de "/app/equipe".
  const ativo = itens.map(([h]) => h).filter((h) => atual === h || atual.startsWith(`${h}/`)).sort((a, b) => b.length - a.length)[0]
  return (
    <nav className={className} aria-label={rotulo}>
      {itens.map(([href, nome]) => <Link key={href} href={href} aria-current={href === ativo ? 'page' : undefined}>{nome}</Link>)}
    </nav>
  )
}
