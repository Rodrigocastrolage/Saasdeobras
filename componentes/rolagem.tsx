'use client'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'

/**
 * No celular quem rola é esta área, não a página: barra com position fixed se solta no iPhone depois do teclado.
 * Como o navegador só cuida da rolagem da página, aqui se volta ao topo ao trocar de tela e ao ponto certo no "voltar".
 */
export function Rolagem({ children }: { children: React.ReactNode }) {
  const caminho = usePathname(), area = useRef<HTMLElement>(null), lugares = useRef(new Map<string, number>()), voltando = useRef(false), atual = useRef(caminho)

  useEffect(() => {
    const el = area.current!, guardados = lugares.current
    // Na primeira vez não mexe: a pessoa pode já ter rolado antes de o sistema terminar de carregar.
    if (atual.current !== caminho) {
      if (voltando.current) el.scrollTop = guardados.get(caminho) ?? 0
      else if (!location.hash) el.scrollTop = 0
    }
    voltando.current = false
    atual.current = caminho
    // Na troca, o conteúdo novo mexe na rolagem quando o endereço já é outro: esse ponto não vale.
    const anotar = () => { if (location.pathname === caminho) guardados.set(caminho, el.scrollTop) }
    el.addEventListener('scroll', anotar, { passive: true })
    return () => el.removeEventListener('scroll', anotar)
  }, [caminho])

  useEffect(() => {
    const voltou = () => { voltando.current = location.pathname !== atual.current }
    // O teclado do iPhone empurra a página inteira e às vezes não devolve.
    const assentar = () => setTimeout(() => {
      const digitando = document.activeElement?.matches('input, textarea, select')
      if (!digitando && window.scrollY > 0 && document.documentElement.scrollHeight <= window.innerHeight + 1) window.scrollTo(0, 0)
    }, 100)
    window.addEventListener('popstate', voltou, true) // captura: roda antes do Next, que já troca a tela nesse evento
    document.addEventListener('focusout', assentar); window.visualViewport?.addEventListener('resize', assentar)
    return () => { window.removeEventListener('popstate', voltou, true); document.removeEventListener('focusout', assentar); window.visualViewport?.removeEventListener('resize', assentar) }
  }, [])

  return <main className="conteudo" ref={area}>{children}</main>
}
