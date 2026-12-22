import { Marca } from '@/componentes/pecas'

export default function Porta({ children }: { children: React.ReactNode }) {
  return (
    <div className="entrada">
      <aside>
        <Marca claro tamanho={48} />
        <div className="frase">
          <h2>Prazo, material e dinheiro da obra em um lugar só.</h2>
          <p>Saiba quando a obra acaba, quanto vai custar e o que falta comprar, enquanto ainda dá para corrigir.</p>
        </div>
        <p className="modulos-nomes pequeno">Diário · Cronograma · Materiais · Dinheiro · Assistente</p>
      </aside>
      <main><div>{children}</div></main>
    </div>
  )
}
