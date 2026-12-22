import Link from 'next/link'

export default function NaoEncontrado() {
  return <main className="porta"><div className="placa"><header><h1>Página não encontrada</h1></header><div className="corpo"><p>O endereço está errado ou o registro foi excluído.</p><Link href="/app">Ir para as obras</Link></div></div></main>
}
