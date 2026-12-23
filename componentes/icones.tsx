// Traço de 1,75 px em grade de 24, como na identidade.
const TRACOS = {
  geral: <><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="3" width="8" height="8" rx="1.5" /><rect x="3" y="13" width="8" height="8" rx="1.5" /><rect x="13" y="13" width="8" height="8" rx="1.5" /></>,
  entrega: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4M9 15l2 2 4-4" /></>,
  historico: <><path d="M6 3v18M11 6h9M11 12h9M11 18h9" /><circle cx="6" cy="6" r="2" /><circle cx="6" cy="12" r="2" /><circle cx="6" cy="18" r="2" /></>,
  cronograma: <path d="M3 5h10v3H3zM8 10.5h10v3H8zM12 16h9v3h-9z" />,
  materiais: <path d="M3 6h8v5H3zM13 6h8v5h-8zM8 13h8v5H8z" />,
  dinheiro: <><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /></>,
  diario: <path d="M5 3h14v18H5zM9 8h6M9 12h6M9 16h3" />,
  cotacoes: <path d="M12 3v18M7 21h10M5 6h14M5 6l-3 7h6zM19 6l-3 7h6z" />,
  contas: <path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" />,
  maodeobra: <path d="M4 17h16M5 17a7 7 0 0 1 14 0M10 10V6h4v4" />,
  ferramentas: <path d="M14.5 6.5a4.5 4.5 0 0 1 6-2.5l-3 3 .5 2 2 .5 1.5-1.5a4.5 4.5 0 0 1-6 4L8 19.5a2.1 2.1 0 0 1-3-3L12.5 9" />,
  relatorio: <path d="M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h5" />,
  calculadora: <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8 7h8M9 12h.5M12 12h.5M15 12h.5M9 16h.5M12 16h.5M15 16h.5" /></>,
  assistente: <path d="M4 5h16v11H10l-5 4v-4H4zM8 9h8M8 12h5" />,
  obras: <path d="M4 21V8l8-5 8 5v13zM9 21v-6h6v6" />,
  equipe: <><circle cx="9" cy="8" r="3.5" /><path d="M3 20c0-3.5 2.5-5.5 6-5.5s6 2 6 5.5M16 5a3.5 3.5 0 0 1 0 6.5M17.5 15c2.2.6 3.5 2.3 3.5 5" /></>,
  ajustes: <><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.5" /><circle cx="8" cy="17" r="2.5" /></>,
  conta: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.5-6.5 8-6.5s8 2.5 8 6.5" /></>,
  mais: <path d="M5 12h.5M12 12h.5M19 12h.5" strokeWidth="3" strokeLinecap="round" />,
  enviar: <path d="M4 12h15M13 6l6 6-6 6" />,
  fechar: <path d="M6 6l12 12M18 6L6 18" />,
  certo: <path d="M4 12l5 5L20 6" strokeWidth="2.5" />,
  alerta: <path d="M12 4l9 16H3zM12 10v4M12 17v.5" strokeWidth="2.5" />,
  relogio: <><circle cx="12" cy="12" r="9" strokeWidth="2.5" /><path d="M12 7v5l3 2" strokeWidth="2.5" /></>,
}
export type NomeIcone = keyof typeof TRACOS

export const Icone = ({ nome, tamanho = 18 }: { nome: NomeIcone; tamanho?: number }) => (
  <svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">{TRACOS[nome]}</svg>
)

/** Cinco tijolos que formam um sinal de certo; o último, azul, é a entrega. */
export const Simbolo = ({ tamanho = 26, claro = false }: { tamanho?: number; claro?: boolean }) => (
  <svg width={tamanho} height={tamanho} viewBox="0 0 64 64" aria-hidden="true">
    <rect width="64" height="64" rx="14" fill={claro ? '#fff' : 'var(--simbolo)'} />
    <g fill={claro ? '#111827' : 'var(--tijolo)'}><rect x="9" y="33" width="14" height="8" rx="1.5" /><rect x="17" y="43" width="14" height="8" rx="1.5" /><rect x="25" y="33" width="14" height="8" rx="1.5" /><rect x="33" y="23" width="14" height="8" rx="1.5" /></g>
    <rect x="41" y="13" width="14" height="8" rx="1.5" fill={claro ? '#2563eb' : 'var(--entrega)'} />
  </svg>
)
