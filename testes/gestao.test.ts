import { expect, it } from 'vitest'
import { limparJpeg } from '@/lib/arquivo'
import { avisosDeContas, preverCaixa, vencimentos, type Conta } from '@/lib/contas'
import { compararPropostas, type Proposta } from '@/lib/cotacao'

it('parcelas: mensal volta ao dia combinado depois do mês curto', () => {
  expect(vencimentos('2026-01-31', 4, 'mensal')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'])
  expect(vencimentos('2026-12-20', 2, 'mensal')).toEqual(['2026-12-20', '2027-01-20'])
  expect(vencimentos('2026-02-20', 3, 'semanal')).toEqual(['2026-02-20', '2026-02-27', '2026-03-06'])
  expect(vencimentos('2026-02-20', 2, 'quinzenal')).toEqual(['2026-02-20', '2026-03-07'])
})

const conta = (c: Partial<Conta>): Conta => ({ id: 'x', tipo: 'pagar', descricao: 'Conta', pessoa: '', valor_centavos: 100, vencimento: '2026-03-10', ja_lancado: false, ...c })
it('previsão de caixa', () => {
  const hoje = '2026-03-05'
  // 1000 - 600 (vencida, sai hoje) = 400; dia 10: + 200 - 700 = -100; dia 20: + 500 = 400
  const l = [conta({ valor_centavos: 600, vencimento: '2026-03-01' }), conta({ valor_centavos: 700 }), conta({ tipo: 'receber', valor_centavos: 200 }), conta({ tipo: 'receber', valor_centavos: 500, vencimento: '2026-03-20' })]
  expect(preverCaixa(1000, l, hoje)).toEqual({ final: 400, falta: { data: '2026-03-10', valor: 100 } })
  // Atrasado a receber, boleto já lançado e conta além do prazo não mudam o caixa.
  expect(preverCaixa(50, [conta({ tipo: 'receber', vencimento: '2026-03-01' }), conta({ ja_lancado: true }), conta({ vencimento: '2026-05-01' })], hoje)).toEqual({ final: 50, falta: null })
  // Entra e sai no mesmo dia: não falta.
  expect(preverCaixa(0, [conta({}), conta({ tipo: 'receber' })], hoje).falta).toBeNull()
  const titulos = (saldo: number | null) => avisosDeContas(l, hoje, saldo).map((d) => d.titulo)
  expect(titulos(1000)).toEqual(['1 conta vencida', 'Vai faltar dinheiro em 10/03/2026'])
  expect(titulos(null)).toEqual(['1 conta vencida'])
})

it('melhor compra conta o frete', () => {
  const itens = [{ id: 'cimento' }, { id: 'areia' }]
  const loja = (id: string, frete_centavos: number, precos: Proposta['precos']): Proposta => ({ id, fornecedor: id, frete_centavos, precos })
  // A: 1000+500+100 = 1600. B: 900+700+50 = 1650. Dividir: 900(B)+500(A)+150 = 1550.
  const r = compararPropostas(itens, [loja('A', 100, { cimento: 1000, areia: 500 }), loja('B', 50, { cimento: 900, areia: 700 })])
  expect(r.linhas.map((l) => l.total)).toEqual([1600, 1650])
  expect([r.unica?.id, r.dividida?.total, r.economia]).toEqual(['A', 1550, 100])
  // Com frete de 300 em B, dividir dá 1800: melhor tudo em A.
  expect(compararPropostas(itens, [loja('A', 100, { cimento: 1000, areia: 500 }), loja('B', 300, { cimento: 900, areia: 700 })]).dividida).toBeNull()
  // Ninguém tem tudo, mas juntos têm. Loja incompleta não vira "melhor".
  const parcial = compararPropostas(itens, [loja('A', 0, { cimento: 10 }), loja('B', 0, { areia: 20 })])
  expect([parcial.unica, parcial.dividida?.total, parcial.linhas[0].faltam]).toEqual([null, 30, 1])
  expect(compararPropostas(itens, [loja('A', 0, { cimento: 10 })])).toMatchObject({ unica: null, dividida: null, economia: 0 })
  expect(compararPropostas([], [loja('A', 5, {})])).toMatchObject({ unica: null, dividida: null })
})

it('JPEG: tira GPS e recusa cabeçalho mentiroso', () => {
  const seg = (m: number, ...d: number[]) => [0xff, m, (d.length + 2) >> 8, (d.length + 2) & 255, ...d]
  const sof = (bits = 8, alt = 100, cores = 3) => seg(0xc0, bits, alt >> 8, alt & 255, 0, 100, cores, 0, 0, 0)
  const jpeg = (...s: number[][]) => Uint8Array.from([0xff, 0xd8, ...s.flat(), ...seg(0xda, 1), 1, 2, 3, 0xff, 0xd9])
  const letras = (t: string) => [...t].map((c) => c.charCodeAt(0)), app0 = seg(0xe0, ...letras('JFIF\0'), 1), gps = seg(0xe1, 71, 80, 83)
  expect([...limparJpeg(jpeg(app0, gps, seg(0xfe, 9), sof()))!]).toEqual([...jpeg(app0, sof())])
  // Metadado disfarçado de JFIF/perfil de cor, entre varreduras e depois do fim da imagem.
  const sos = [...seg(0xda, 1), 1, 0xff, 0, 0xff, 0xd0, 2], fim = [0xff, 0xd9]
  const sujo = Uint8Array.from([0xff, 0xd8, ...seg(0xe0, 1, 2), ...seg(0xe2, ...letras('GPS')), ...sof(), ...sos, ...gps, ...seg(0xfe, 7), ...sos, ...fim, 0xff, 0xd8, ...gps])
  expect([...limparJpeg(sujo)!]).toEqual([0xff, 0xd8, ...sof(), ...sos, ...sos, ...fim])
  for (const ruim of [jpeg(sof(255)), jpeg(sof(8, 65535)), jpeg(sof(8, 0)), jpeg(sof(8, 100, 2)), jpeg(sof(), sof()), jpeg(), jpeg(sof()).slice(0, 12), Uint8Array.from([0xff, 0xd8, 0xff]), Uint8Array.from([0xff, 0xd8, ...Array(5000).fill(0)])])
    expect(limparJpeg(ruim)).toBeNull()
})
