import { describe, expect, it } from 'vitest'
import { calcular } from '@/lib/calculadora'
import { aComprar, dias, lerNumero, quantidade, somarDias } from '@/lib/formato'

const qtd = (id: string, v: Record<string, number>) => Object.fromEntries((calcular(id, v) ?? []).map((i) => [i.nome, i.quantidade]))

describe('calculadora', () => {
  it('laje de 10 m³ sem perda', () => {
    expect(qtd('concreto', { comprimento: 10, largura: 10, espessura: 10, perda: 0 })).toEqual({ 'Cimento 50 kg': 70, 'Areia média': 5, 'Brita 1': 7.6 })
  })
  it('desconta vãos e soma perda na parede de bloco', () => {
    // (10×3 − 2) × 1,1 × 12,5 = 385
    expect(qtd('bloco', { comprimento: 10, altura: 3, vaos: 2 })['Bloco 14×19×39']).toBe(385)
  })
  it('piso de 20 m² com 10%', () => {
    expect(qtd('piso', { area: 20 })).toEqual({ 'Piso cerâmico': 22, 'Argamassa colante 20 kg': 6, Rejunte: 7 })
  })
  it('recusa medida ausente, negativa ou absurda e serviço desconhecido', () => {
    expect(calcular('concreto', { comprimento: 10 })).toBeNull()
    expect(calcular('piso', { area: -1 })).toBeNull()
    expect(calcular('piso', { area: 1e9 })).toBeNull()
    expect(calcular('constructor', {})).toBeNull()
  })
})

describe('números e datas', () => {
  it.each([['1.234,56', 1234.56], ['R$ 1.500', 1500], ['12,5', 12.5], ['12.5', 12.5], ['380.000', 380000], ['0', 0], ['0.500', 0.5]])('lê %s', (t, n) => expect(lerNumero(t)).toBe(n))
  it.each(['', 'abc', '-5', '1e9', '1,2,3', 'Infinity'])('recusa "%s"', (t) => expect(lerNumero(t)).toBeNaN())
  it('mostra o lançado como é e arredonda só a compra', () => {
    expect(quantidade(0.5, 'saco')).toBe('0,5 saco')
    expect(aComprar(37.65, 'saco')).toBe('38 sacos')
    expect(aComprar(0, 'saco')).toBe('0 saco')
    expect(aComprar(1.42, 'm³')).toBe('1,5 m³')
  })
  it('soma e conta dias', () => {
    expect(somarDias('2026-02-27', 2)).toBe('2026-03-01')
    expect(dias('2026-01-01', '2026-12-31')).toBe(364)
  })
})
