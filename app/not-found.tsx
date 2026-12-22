import Link from 'next/link'

export default function NaoEncontrado() {
  return <main className="centro"><div className="folha"><h1>Página não encontrada</h1><p>O endereço está errado ou o registro foi excluído.</p><Link href="/app">Ir para as obras</Link></div></main>
}
