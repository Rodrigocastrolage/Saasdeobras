import { describe, expect, it } from 'vitest'
import { avisoDeSoma, chaveDoItem, chaveValida, converter, decodificarXml, identificar, lerNotaXml, lerXml, ratear, sugerirMateriais, unidadePadrao } from '@/lib/nota'
import { montarNota, type NotaBruta } from '@/lib/nota-ia'
import { nfe } from './nota-exemplo'

describe('XML da nota', () => {
  it('lê fornecedor, data, itens e o custo de verdade de cada um', () => {
    const n = lerNotaXml(nfe())
    expect(n).toMatchObject({ fornecedor: 'Olaria & Cia', data: '2026-01-10', numero: '1234', identidade: '11222333000181/1234', avisos: [] })
    expect(n.itens).toEqual([
      { descricao: 'TIJ CER 8F 9X19X19', quantidade: 30, unidade: 'MIL', total_centavos: 6_000_000 },
      // 4.250,00 − 50,00 + 80,00 frete + 5,50 IPI + 10,00 ST = 4.295,50; o ICMS comum já está no preço
      { descricao: 'CIMENTO CP II 50KG', quantidade: 100, unidade: 'SC', total_centavos: 429_550 },
    ])
    expect(n.total_centavos).toBe(6_429_550)
  })
  it('avisa quando a soma não bate, e ignora item fora do total', () => {
    expect(lerNotaXml(nfe({ total: 70_000 })).avisos[0]).toMatch(/não bate com o total/)
    const brinde = '<det><prod><xProd>BRINDE</xProd><uCom>UN</uCom><qCom>1</qCom><vProd>9.00</vProd><indTot>0</indTot></prod></det>'
    expect(lerNotaXml(nfe({ extra: brinde })).itens).toHaveLength(2)
  })
  it('lê arquivo antigo em ISO-8859-1', () => {
    const xml = nfe().replace('UTF-8', 'ISO-8859-1').replace('TIJ CER', 'TIJOLO CERÂMICO')
    expect(lerNotaXml(decodificarXml(Buffer.from(xml, 'latin1'))).itens[0].descricao).toContain('CERÂMICO')
  })
  it('recusa devolução, outro documento e arquivo quebrado com mensagem clara', () => {
    expect(() => lerNotaXml(nfe().replace('<finNFe>1', '<finNFe>4'))).toThrow(/devolução/)
    expect(() => lerNotaXml('<CompNfse><Nfse/></CompNfse>')).toThrow(/não é de nota de produto/)
    expect(() => lerNotaXml(nfe().slice(0, 900))).toThrow(/incompleto/)
    expect(() => lerXml('<a><b></a></b>')).toThrow(/danificado/)
  })
})

describe('unidade e material', () => {
  it('converte só o que é seguro', () => {
    expect(converter(30, 'MIL', 'un')).toBe(30_000)
    expect(converter(500, 'UN', 'milheiro')).toBe(0.5)
    expect(converter(2, 'TON', 'kg')).toBe(2000)
    expect(converter(100, 'SC', 'sacos')).toBe(100)
    expect(converter(10, 'CX', 'm²')).toBeNull()
    expect(unidadePadrao('constructor')).toBe('constructor')
    expect(unidadePadrao('LT')).toBe('lt') // lata ou litro? não adivinha
  })
  const m = (id: string, nome: string, etapa: string | null = null) => ({ id, nome, unidade: 'un', etapa })
  const lista = [m('t', 'Tijolo cerâmico'), m('c', 'Cimento 50 kg'), m('p50', 'Tubo PVC 50 mm'), m('p100', 'Tubo PVC 100 mm'), m('f15', 'Cabo flexível 1,5 mm²'), m('f25', 'Cabo flexível 2,5 mm²')]
  const sugerir = (d: string, l = lista, antes = new Map<string, string>()) => sugerirMateriais([d], l, antes)[0]
  it('acha pelo nome abreviado e respeita a medida', () => {
    expect(sugerir('TIJ CER 8F 9X19X19')).toBe('t')
    expect(sugerir('CIMENTO CP II 50KG')).toBe('c')
    expect(sugerir('TUBO PVC ESG DN 100 6M')).toBe('p100')
    expect(sugerir('CABO FLEX 2,5MM AZUL')).toBe('f25')
    expect(sugerir('TUBO PVC 75MM')).toBeNull()
    expect(sugerir('PARAFUSO')).toBeNull()
  })
  it('na dúvida não sugere, e lembra da escolha anterior', () => {
    expect(sugerir('CIMENTO', [m('a', 'Cimento', 'Fundação'), m('b', 'Cimento', 'Reboco')])).toBeNull()
    expect(sugerir('CIMENTO  cp', lista, new Map([[chaveDoItem('Cimento CP'), 'p50']]))).toBe('p50')
    expect(sugerir('TIJ CER', lista, new Map([[chaveDoItem('TIJ CER'), 'apagado']]))).toBe('t')
  })
})

describe('contas e identificação', () => {
  const item = (total_centavos: number) => ({ descricao: 'x', quantidade: 1, unidade: 'un', total_centavos })
  it('divide o frete fechando no centavo', () => {
    // 100,00 em três itens de 33,33/33,33/33,34 com 10,00 de frete → soma 110,00
    const r = ratear([item(3333), item(3333), item(3334)], 11_000)
    expect(r.reduce((s, i) => s + i.total_centavos, 0)).toBe(11_000)
    // 60 e 40 com 10 de desconto → 54 e 36
    expect(ratear([item(6000), item(4000)], 9000).map((i) => i.total_centavos)).toEqual([5400, 3600])
    expect(avisoDeSoma(r, 11_000)).toBeNull()
  })
  it('a mesma nota tem a mesma identidade por chave ou por CNPJ e número', () => {
    const chave = nfe().match(/<chNFe>(\w+)/)![1]
    expect(chaveValida(chave)).toBe(true)
    expect(chaveValida(chave.slice(0, 43) + ((Number(chave[43]) + 1) % 10))).toBe(false)
    expect(identificar({ chave })).toBe(identificar({ cnpj: '11.222.333/0001-81', numero: '000.001.234' }))
    expect(identificar({ numero: '' })).toBe('')
  })
})

describe('foto lida pela IA', () => {
  const bruta = (p: Partial<NotaBruta> = {}): NotaBruta => ({
    eh_nota_de_compra: true, fornecedor: 'Depósito', cnpj: null, numero: '55', chave_de_acesso: null, data_emissao: '2026-02-10',
    itens: [{ descricao: 'TIJOLO', quantidade: 30_000, unidade: 'UN', valor_total: 60_000 }, { descricao: 'CAL', quantidade: 10, unidade: 'SC', valor_total: 40_000 }],
    acrescimos: 1000, desconto: null, valor_total: 101_000, dificil_de_ler: false, ...p,
  })
  it('divide o frete só quando a conta impressa fecha', () => {
    // 60.000 + 40.000 + 1.000 = 101.000 → 60.600 e 40.400
    expect(montarNota(bruta()).itens.map((i) => i.total_centavos)).toEqual([6_060_000, 4_040_000])
    const n = montarNota(bruta({ valor_total: 150_000 }))
    expect(n.itens[0].total_centavos).toBe(6_000_000)
    expect(n.avisos.join()).toMatch(/não bate/)
  })
  it('número que faltou vira aviso, nunca invenção', () => {
    const n = montarNota(bruta({ dificil_de_ler: true, data_emissao: '31/02', itens: [{ descricao: 'TIJOLO', quantidade: null, unidade: null, valor_total: -5 }] }))
    expect(n.itens[0]).toMatchObject({ quantidade: 0, total_centavos: 0 })
    expect(n.data).toBeNull()
    expect(n.avisos.join()).toMatch(/Um item ficou sem.*difíceis de ler.*não bate.*data/)
  })
  it('o que não é nota é recusado', () => {
    expect(() => montarNota(bruta({ eh_nota_de_compra: false }))).toThrow(/não parece/)
    expect(() => montarNota(bruta({ itens: [] }))).toThrow(/nenhum item/)
  })
})
