export const APP = 'Obra Certa'

const real = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const realCurto = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
const medida = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 })
const num = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })

export const dinheiro = (centavos: number) => real.format(centavos / 100)
export const dinheiroCurto = (centavos: number) => realCurto.format(centavos / 100)
export const numero = (n: number) => num.format(n)
export const data = (iso: string) => iso.split('-').reverse().join('/')
export const mesAno = (iso: string) =>
  `${new Date(`${iso}T12:00:00Z`).toLocaleDateString('pt-BR', { month: 'short', timeZone: 'UTC' }).replace('.', '')}/${iso.slice(2, 4)}`
export const plural = (n: number, um: string, varios: string) => `${numero(n)} ${n === 1 ? um : varios}`

const CONTAVEIS = /^(un|saco|barra|rolo|lata|peça|galão|balde|caixa)s?$/i
const VARIAS = /^(saco|barra|rolo|lata|milheiro|peça|balde|caixa|litro)$/i
/** Quantidade como foi lançada: "38 sacos", "0,5 saco", "1,5 m³". */
export const quantidade = (n: number, unidade: string) => `${medida.format(n)} ${n > 1 && VARIAS.test(unidade) ? `${unidade}s` : unidade}`
/** Quantidade a comprar: arredonda para cima, porque ninguém compra meio saco. */
export const aComprar = (n: number, unidade: string) =>
  quantidade(Math.max(0, CONTAVEIS.test(unidade) ? Math.ceil(n - 1e-6) : Math.ceil(n * 10 - 1e-6) / 10), unidade)

export const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
export const dias = (de: string, ate: string) => Math.round((Date.parse(ate) - Date.parse(de)) / 86_400_000)
export const somarDias = (iso: string, n: number) => new Date(Date.parse(iso) + Math.round(n) * 86_400_000).toISOString().slice(0, 10)

/** Lê número digitado à brasileira: "1.234,56", "R$ 1.500", "12,5" ou "12.5". NaN se não entender. */
export function lerNumero(texto: string) {
  let s = texto.replace(/[R$\s ]/g, '')
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN
}
