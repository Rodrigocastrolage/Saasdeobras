// Quantitativos usuais de obra. São médias de mercado para orçar e comprar; o projeto e o fabricante mandam mais.
export type ItemCalculado = { nome: string; unidade: string; quantidade: number }
export type Servico = {
  nome: string
  campos: { id: string; rotulo: string; unidade: string; padrao?: number }[]
  premissa: string
  calcular: (v: Record<string, number>) => ItemCalculado[]
}

const cima = (n: number) => Math.ceil(n - 1e-9)
const uma = (n: number) => Math.ceil(n * 10 - 1e-9) / 10

/** Argamassa 1:4 para assentar e contrapiso, por m³: 7,3 sacos de cimento e 1,05 m³ de areia. */
const argamassa = (m3: number): ItemCalculado[] => [
  { nome: 'Cimento 50 kg', unidade: 'saco', quantidade: cima(m3 * 7.3) },
  { nome: 'Areia média', unidade: 'm³', quantidade: uma(m3 * 1.05) },
]

export const SERVICOS = {
  concreto: {
    nome: 'Concreto (laje, viga, sapata)',
    campos: [
      { id: 'comprimento', rotulo: 'Comprimento', unidade: 'm' },
      { id: 'largura', rotulo: 'Largura', unidade: 'm' },
      { id: 'espessura', rotulo: 'Altura ou espessura', unidade: 'cm', padrao: 10 },
    ],
    premissa: 'Traço 1:2:3 em volume, feito na obra: 7 sacos de cimento por m³. Não inclui aço nem forma. Resistência estrutural é definida pelo projetista.',
    calcular: (v) => {
      const m3 = v.comprimento * v.largura * (v.espessura / 100) * (1 + v.perda / 100)
      return [
        { nome: 'Cimento 50 kg', unidade: 'saco', quantidade: cima(m3 * 7) },
        { nome: 'Areia média', unidade: 'm³', quantidade: uma(m3 * 0.5) },
        { nome: 'Brita 1', unidade: 'm³', quantidade: uma(m3 * 0.76) },
      ]
    },
  },
  bloco: {
    nome: 'Parede de bloco 14×19×39',
    campos: [
      { id: 'comprimento', rotulo: 'Comprimento da parede', unidade: 'm' },
      { id: 'altura', rotulo: 'Altura', unidade: 'm', padrao: 2.8 },
      { id: 'vaos', rotulo: 'Portas e janelas', unidade: 'm²', padrao: 0 },
    ],
    premissa: '12,5 blocos por m² com junta de 1 cm; 0,012 m³ de argamassa por m².',
    calcular: (v) => {
      const m2 = Math.max(0, v.comprimento * v.altura - v.vaos) * (1 + v.perda / 100)
      return [{ nome: 'Bloco 14×19×39', unidade: 'un', quantidade: cima(m2 * 12.5) }, ...argamassa(m2 * 0.012)]
    },
  },
  tijolo: {
    nome: 'Parede de tijolo baiano 9×19×19',
    campos: [
      { id: 'comprimento', rotulo: 'Comprimento da parede', unidade: 'm' },
      { id: 'altura', rotulo: 'Altura', unidade: 'm', padrao: 2.8 },
      { id: 'vaos', rotulo: 'Portas e janelas', unidade: 'm²', padrao: 0 },
    ],
    premissa: '25 tijolos por m², assentados com 9 cm de espessura e junta de 1 cm; 0,012 m³ de argamassa por m².',
    calcular: (v) => {
      const m2 = Math.max(0, v.comprimento * v.altura - v.vaos) * (1 + v.perda / 100)
      return [{ nome: 'Tijolo baiano 9×19×19', unidade: 'un', quantidade: cima(m2 * 25) }, ...argamassa(m2 * 0.012)]
    },
  },
  reboco: {
    nome: 'Reboco (massa única)',
    campos: [
      { id: 'area', rotulo: 'Área', unidade: 'm²' },
      { id: 'espessura', rotulo: 'Espessura', unidade: 'cm', padrao: 2 },
    ],
    premissa: 'Traço 1:2:8 (cimento, cal e areia). Conte os dois lados da parede.',
    calcular: (v) => {
      const m3 = v.area * (v.espessura / 100) * (1 + v.perda / 100)
      return [
        { nome: 'Cimento 50 kg', unidade: 'saco', quantidade: cima(m3 * 3.65) },
        { nome: 'Cal hidratada 20 kg', unidade: 'saco', quantidade: cima(m3 * 9.1) },
        { nome: 'Areia média', unidade: 'm³', quantidade: uma(m3 * 1.05) },
      ]
    },
  },
  contrapiso: {
    nome: 'Contrapiso',
    campos: [
      { id: 'area', rotulo: 'Área', unidade: 'm²' },
      { id: 'espessura', rotulo: 'Espessura', unidade: 'cm', padrao: 4 },
    ],
    premissa: 'Traço 1:4 (cimento e areia).',
    calcular: (v) => argamassa(v.area * (v.espessura / 100) * (1 + v.perda / 100)),
  },
  piso: {
    nome: 'Piso ou revestimento cerâmico',
    campos: [
      { id: 'area', rotulo: 'Área', unidade: 'm²' },
      { id: 'colante', rotulo: 'Argamassa colante', unidade: 'kg por m²', padrao: 5 },
    ],
    premissa: '0,3 kg de rejunte por m². Peça de 30×30 ou maior costuma pedir dupla colagem: use 8 kg de argamassa por m² e confira a embalagem.',
    calcular: (v) => {
      const m2 = v.area * (1 + v.perda / 100)
      return [
        { nome: 'Piso cerâmico', unidade: 'm²', quantidade: uma(m2) },
        { nome: 'Argamassa colante 20 kg', unidade: 'saco', quantidade: cima((m2 * v.colante) / 20) },
        { nome: 'Rejunte', unidade: 'kg', quantidade: cima(m2 * 0.3) },
      ]
    },
  },
  pintura: {
    nome: 'Pintura',
    campos: [
      { id: 'area', rotulo: 'Área de parede e teto', unidade: 'm²' },
      { id: 'demaos', rotulo: 'Demãos', unidade: '', padrao: 2 },
    ],
    premissa: 'Rendimento de 10 m² por litro por demão, mais uma demão de selador.',
    calcular: (v) => {
      const m2 = v.area * (1 + v.perda / 100)
      return [
        { nome: 'Tinta acrílica 18 L', unidade: 'lata', quantidade: cima((m2 * v.demaos) / 10 / 18) },
        { nome: 'Selador acrílico 18 L', unidade: 'lata', quantidade: cima(m2 / 10 / 18) },
      ]
    },
  },
} satisfies Record<string, Servico>

export type IdServico = keyof typeof SERVICOS

/** Valida e calcula. Devolve null se faltar medida ou vier número absurdo. */
export function calcular(id: string, valores: Record<string, number>): ItemCalculado[] | null {
  if (!Object.hasOwn(SERVICOS, id)) return null
  const s: Servico = SERVICOS[id as IdServico]
  const v: Record<string, number> = { perda: valores.perda ?? 10 }
  for (const c of s.campos) v[c.id] = valores[c.id] ?? c.padrao ?? NaN
  if (Object.values(v).some((n) => !Number.isFinite(n) || n < 0 || n > 1_000_000) || v.perda > 100) return null
  const itens = s.calcular(v).filter((i) => i.quantidade > 0)
  return itens.length ? itens : null
}
