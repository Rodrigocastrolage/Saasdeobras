import { Marca } from '@/componentes/pecas'

export default function Porta({ children }: { children: React.ReactNode }) {
  return <main className="porta"><div className="formulario" style={{ justifyItems: 'center', width: '100%' }}><Marca />{children}</div></main>
}
