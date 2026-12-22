import { describe, expect, it } from 'vitest'
import { analisar, analisarMaterial, compararCompras, explicarVariacao, progressoGeral, progressoPlanejado, ritmoRecente, type Marco, type Entrada, type Etapa, type Material } from '@/lib/previsao'

const etapa = (p: Partial<Etapa>): Etapa => ({ id: 'e1', nome: 'Alvenaria', ordem: 0, peso: 100, inicio_previsto: '2026-01-01', fim_previsto: '2026-04-10', progresso: 0, ...p })
const material = (p: Partial<Material>): Material => ({
  id: 'm1', nome: 'Cimento', unidade: 'saco', etapa_id: null, etapa: null, qtd_prevista: 100, preco_previsto_centavos: 4000,
  comprado: 0, consumido: 0, perdido: 0, consumido_30d: 0, dias_de_uso: 30, gasto_centavos: 0, compras_30d: 0,
  ultimo_preco: null, ultimo_fornecedor: null, menor_preco: null, menor_fornecedor: null, compras: [], ...p,
})
const entrada = (p: Partial<Entrada>): Entrada => ({
  obra: { id: 'o', nome: 'Casa', endereco: '', tipo: 'residencial', area_m2: 100, inicio: '2026-01-01', fim_previsto: '2026-04-11', orcamento_centavos: 10_000_000, situacao: 'andamento' },
  etapas: [], materiais: [], historico: [], aportes_centavos: 0, gastos_centavos: 0, fixo_90d_centavos: 0, dias_parados_30d: 0, hoje: '2026-02-20', ...p,
})

const marco = (data: string, progresso: number, base = false): Marco => ({ data, progresso, base })

describe('avanço', () => {
  it('pondera as etapas pelo peso', () => {
    expect(progressoGeral([{ peso: 30, progresso: 100 }, { peso: 70, progresso: 0 }])).toBe(30)
    expect(progressoGeral([])).toBe(0)
  })
  it('planejado vai de 0 a 100 nas pontas', () => {
    const o = entrada({}).obra
    expect(progressoPlanejado(o, [etapa({})], '2025-12-31')).toBe(0)
    expect(progressoPlanejado(o, [etapa({})], '2026-02-19')).toBe(50)
    expect(progressoPlanejado(o, [etapa({})], '2026-12-01')).toBe(100)
  })
})

describe('prazo', () => {
  it('usa a média quando não há histórico recente', () => {
    // 50 dias para fazer 25% → faltam 150 dias
    const a = analisar(entrada({ etapas: [etapa({ progresso: 25 })] }))
    expect(a.dias_restantes).toBe(150)
    expect(a.atraso_dias).toBe(100)
  })
  it('prefere o ritmo das últimas semanas', () => {
    // de 10% para 40% em 30 dias = 1%/dia → faltam 60
    const a = analisar(entrada({ etapas: [etapa({ progresso: 40 })], historico: [marco('2026-01-10', 5, true), marco('2026-01-21', 10)] }))
    expect(a.dias_restantes).toBe(60)
    expect(a.confianca).toBe('boa')
  })
  it('obra não iniciada mantém a duração do plano', () => {
    const a = analisar(entrada({ etapas: [etapa({})], hoje: '2025-12-01' }))
    expect(a.fim_estimado).toBe('2026-04-11')
    expect(a.atraso_dias).toBe(0)
  })
  it('avisa quando o avanço parou', () => {
    const a = analisar(entrada({ etapas: [etapa({ progresso: 20 })], historico: [marco('2026-01-15', 20, true)] }))
    expect(a.parada).toBe(true)
    expect(a.dicas.some((d) => d.titulo.includes('não muda'))).toBe(true)
  })
  it('cadastrar o que já existia não vira ritmo', () => {
    // começou há 180 dias, cadastrada em dois dias com 60%: ritmo = 60/180, faltam 120 dias
    const o = { ...entrada({}).obra, inicio: '2026-01-01', fim_previsto: '2026-10-01' }
    const a = analisar(entrada({ obra: o, hoje: '2026-06-30', etapas: [etapa({ progresso: 60 })], historico: [marco('2026-06-14', 16, true), marco('2026-06-15', 60)] }))
    expect(a.dias_restantes).toBe(120)
    expect(a.confianca).toBe('media')
  })
  it('mudança no cronograma recomeça a medição em vez de parecer parada', () => {
    expect(ritmoRecente([marco('2026-01-01', 50, true), marco('2026-01-31', 60), marco('2026-02-15', 40, true)], 40, '2026-02-20')).toEqual({ ritmo: null, parada: false })
  })
  it('histórico esparso parado é parado', () => {
    // 50% há 29 dias e 50% hoje
    expect(ritmoRecente([marco('2025-08-04', 10, true), marco('2026-01-22', 50)], 50, '2026-02-20').parada).toBe(true)
  })
  it('obra que ainda não começou não está parada', () => {
    expect(analisar(entrada({ hoje: '2025-12-12', etapas: [etapa({})], historico: [marco('2025-11-20', 0, true)] })).parada).toBe(false)
  })
  it('pausada não promete data; concluída custa o que gastou', () => {
    const base = { etapas: [etapa({ progresso: 40 })], gastos_centavos: 700, materiais: [material({})] }
    const p = analisar(entrada({ ...base, obra: { ...entrada({}).obra, situacao: 'pausada' } }))
    expect([p.fim_estimado, p.atraso_dias]).toEqual([null, null])
    const c = analisar(entrada({ ...base, obra: { ...entrada({}).obra, situacao: 'concluida' } }))
    expect([c.custo_final_centavos, c.custo_material_falta_centavos]).toEqual([700, 0])
  })
  it('obra pronta não tem data nem dica de atraso', () => {
    const a = analisar(entrada({ etapas: [etapa({ progresso: 100 })], gastos_centavos: 500 }))
    expect(a.fim_estimado).toBeNull()
    expect(a.custo_final_centavos).toBe(500)
  })
})

describe('material', () => {
  it('antes de 20% de avanço usa o previsto', () => {
    const m = analisarMaterial(material({ comprado: 40, consumido: 30 }), 10, 10)
    expect(m.fator).toBeNull()
    expect(m.falta_comprar).toBe(60) // 100 previsto − 40 comprado
  })
  it('projeta o que falta pelo consumo real', () => {
    // 50% pronto, usou 60 de 50 esperados → precisa de mais 60
    const m = analisarMaterial(material({ comprado: 70, consumido: 55, perdido: 5 }), 50, 50)
    expect(m.fator).toBeCloseTo(1.2)
    expect(m.necessidade_total).toBeCloseTo(120)
    expect(m.estoque).toBe(10)
    expect(m.falta_comprar).toBeCloseTo(50)
  })
  it('etapa concluída não pede mais compra', () => {
    expect(analisarMaterial(material({ comprado: 80, consumido: 80 }), 100, 60).falta_comprar).toBe(0)
  })
  it('etapa em 0% não herda o avanço da obra', () => {
    const a = analisar(entrada({ etapas: [etapa({ progresso: 100 }), etapa({ id: 'e2', progresso: 0 })], materiais: [material({ etapa_id: 'e2' })] }))
    expect(a.materiais[0].falta_comprar).toBe(100)
  })
  it('sem etapa, vale o previsto e não manda vender o que ainda será usado', () => {
    // piso comprado inteiro, 5 assentados, obra em 44%: faltam 95 e nada sobra
    const piso = analisarMaterial(material({ comprado: 100, consumido: 5, ultimo_preco: 7900 }), null, 44)
    expect([piso.falta_usar, piso.falta_comprar, piso.sobra_centavos]).toEqual([95, 0, 0])
    // brita toda usada e etapa excluída: não pede mais
    expect(analisarMaterial(material({ qtd_prevista: 30, comprado: 30, consumido: 30 }), null, 40).falta_comprar).toBe(0)
  })
  it('serviço novo somado ao previsto entra inteiro na compra', () => {
    // 320 previstos + 308 novos, 320 comprados → 308 a comprar
    expect(analisarMaterial(material({ qtd_prevista: 628, comprado: 320, consumido: 304 }), 85, 40).falta_comprar).toBe(308)
  })
  it('estoque dura conforme os dias em que houve uso', () => {
    expect(analisarMaterial(material({ comprado: 100, consumido: 50, consumido_30d: 50, dias_de_uso: 5 }), 50, 50).dias_de_estoque).toBe(5)
  })
  it('compra sem baixa não derruba o custo final e pede o lançamento', () => {
    // 50% pronto, 100 mil em material + 50 mil em gastos → perto de 300 mil
    const a = analisar(entrada({ etapas: [etapa({ progresso: 50 })], gastos_centavos: 5_000_000, materiais: [material({ qtd_prevista: 200, comprado: 100, ultimo_preco: 100_000, gasto_centavos: 10_000_000 })] }))
    expect(a.custo_final_centavos).toBe(30_000_000)
    expect(a.dicas.some((d) => d.titulo === 'Falta lançar o uso de material')).toBe(true)
    expect(a.dicas.some((d) => d.titulo.startsWith('Sobrando'))).toBe(false)
  })
  it('sobra provável entra no custo final', () => {
    // etapa 90%: 60 comprados a mil, 10 usados de 10 previstos → usado passa do esperado (9), falta ~1,1 e sobram ~48,9
    const a = analisar(entrada({ etapas: [etapa({ progresso: 90 })], gastos_centavos: 9_000_000, materiais: [material({ etapa_id: 'e1', qtd_prevista: 10, comprado: 60, consumido: 10, ultimo_preco: 100_000, gasto_centavos: 6_000_000 })] }))
    expect(a.custo_final_centavos).toBeCloseTo(10_000_000 / 0.9 + 4_888_889, -1)
  })
  it('compra grátis não zera o preço do que falta', () => {
    expect(analisarMaterial(material({ comprado: 1, ultimo_preco: 0 }), 0, 0).custo_falta_centavos).toBe(99 * 4000)
  })
  it('estoque parado não infla o custo final', () => {
    const base = { etapas: [etapa({ progresso: 50 })], gastos_centavos: 1_000_000 }
    const sem = analisar(entrada(base)).custo_final_centavos
    const com = analisar(entrada({ ...base, materiais: [material({ comprado: 30, consumido: 20, gasto_centavos: 120_000, ultimo_preco: 4000 })], gastos_centavos: 920_000 })).custo_final_centavos
    expect(com).toBe(sem)
  })
})

describe('dicas', () => {
  const m = material({ etapa_id: 'e1', comprado: 70, consumido: 60, consumido_30d: 60, ultimo_preco: 5000, menor_preco: 4000, menor_fornecedor: 'São José', gasto_centavos: 300_000 })
  const { dicas } = analisar(entrada({ etapas: [etapa({ progresso: 50 })], materiais: [m] }))
  it('estoque acabando vem primeiro', () => {
    expect(dicas[0].nivel).toBe('urgente')
    expect(dicas[0].titulo).toBe('Cimento acaba em 5 dias')
  })
  it('calcula a economia do preço melhor já pago', () => {
    const d = dicas.find((x) => x.titulo.startsWith('Você já pagou menos'))!
    expect(d.economia_centavos).toBe(50 * 1000)
  })
  it('calcula o desperdício só sobre o que falta usar', () => {
    const d = dicas.find((x) => x.titulo.includes('além do previsto'))!
    expect(d.titulo).toContain('20%')
    expect(d.economia_centavos).toBe(10 * 5000)
  })
})

describe('comparativo de preços', () => {
  const compra = (data: string, quantidade: number, reais: number, fornecedor = '') => ({ data, quantidade, total_centavos: reais * 100, fornecedor })
  const jan = compra('2026-01-10', 30_000, 60_000, 'Olaria A'), fev = compra('2026-02-10', 30_000, 70_000, 'Olaria B')
  const dica = (compras: typeof jan[], hoje = '2026-02-20') =>
    analisar(entrada({ hoje, etapas: [etapa({ progresso: 10 })], materiais: [material({ nome: 'Tijolo', unidade: 'un', compras })] })).dicas.find((d) => d.titulo.includes('na última compra'))
  it('30 mil tijolos de 60 para 70 mil reais', () => {
    // 2,00 → 2,3333: +16,67%; 70.000 − 30.000 × 2,00 = 10.000 a mais
    const v = compararCompras(fev, jan)!
    expect(v.pct).toBeCloseTo(16.667, 2)
    expect(v.diferenca_centavos).toBe(1_000_000)
    const d = dica([fev, jan])!
    expect(d).toMatchObject({ nivel: 'atencao', titulo: 'Tijolo subiu 16,7% na última compra' })
    expect(d.detalhe.replace(/\s/g, ' ')).toContain('Foi de R$ 2,00 para R$ 2,33 por un, comparando com a compra de 10/01/2026 (Olaria A). Nesta compra, são R$ 10.000,00 a mais.')
  })
  it('maior aumento em reais vem primeiro', () => {
    // areia: 10 × (150 − 100) = 500 a mais; tijolo: 10.000 a mais
    const areia = material({ id: 'a', nome: 'Areia', compras: [compra('2026-02-10', 10, 1500), compra('2026-01-10', 10, 1000)] })
    const a = analisar(entrada({ materiais: [areia, material({ id: 't', nome: 'Tijolo', compras: [fev, jan] })] }))
    expect(a.dicas.filter((d) => d.titulo.includes('subiu')).map((d) => d.titulo.split(' ')[0])).toEqual(['Tijolo', 'Areia'])
  })
  it('compara por unidade: gastar mais comprando mais não é aumento', () => {
    // 60.000 × 2,00 = 120.000
    expect(compararCompras(compra('2026-02-10', 60_000, 120_000), jan)!.pct).toBe(0)
    expect(dica([compra('2026-02-10', 60_000, 120_000), jan])).toBeUndefined()
    // 7,77 ÷ 31 = 38,85 ÷ 155: diferença zero, nunca "-R$ 0,00"
    expect(Object.is(compararCompras(compra('2026-02-10', 155, 38.85), compra('2026-01-10', 31, 7.77))!.diferenca_centavos, 0)).toBe(true)
  })
  it('não avisa sem compra anterior, em queda, abaixo de 5% ou com compra antiga', () => {
    expect(dica([fev])).toBeUndefined()
    expect(dica([jan, fev])).toBeUndefined()
    expect(dica([compra('2026-02-10', 30_000, 62_000), jan])).toBeUndefined() // +3,3%
    expect(dica([fev, jan], '2026-04-12')).toBeUndefined() // 61 dias
  })
  it('queda, quantidade menor e erro de digitação são explicados', () => {
    expect(explicarVariacao('un', jan, fev)!.resumo).toBe('baixou 14,3%') // 2,00 ÷ 2,3333 − 1
    expect(explicarVariacao('un', compra('2026-02-10', 1_000, 2_500), jan)!.detalhe).toContain('quantidade foi bem menor')
    expect(explicarVariacao('un', compra('2026-02-10', 3_000, 60_000), jan)!.detalhe).toContain('digitados certo')
  })
})
