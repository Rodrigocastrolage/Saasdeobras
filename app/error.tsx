'use client'
export default function Falha({ reset }: { reset: () => void }) {
  return <main className="porta"><div className="placa"><header><h1>Algo falhou aqui</h1></header><div className="corpo"><p>Seus dados estão salvos. Tente carregar de novo.</p><button className="botao" onClick={reset}>Tentar de novo</button></div></div></main>
}
