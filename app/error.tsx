'use client'
export default function Falha({ reset }: { reset: () => void }) {
  return <main className="centro"><div className="folha"><h1>Algo falhou aqui</h1><p>Seus dados estão salvos. Tente carregar de novo.</p><button className="botao" onClick={reset}>Tentar de novo</button></div></main>
}
