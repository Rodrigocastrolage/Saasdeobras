'use client'
import { unstable_isUnrecognizedActionError as paginaVelha } from 'next/navigation'
export default function Falha({ error, reset }: { error: Error; reset: () => void }) {
  const velha = paginaVelha(error)
  return (
    <main className="centro"><div className="folha">
      <h1>{velha ? 'O sistema foi atualizado' : 'Algo falhou aqui'}</h1>
      <p>{velha ? 'Atualize a página para continuar.' : 'Seus dados estão salvos. Tente carregar de novo.'}</p>
      <button className="botao" onClick={velha ? () => window.location.reload() : reset}>{velha ? 'Atualizar página' : 'Tentar de novo'}</button>
    </div></main>
  )
}
