import { expect, it } from 'vitest'
import { avisosDeAluguel, custoAluguel, periodos, type Aluguel } from '@/lib/aluguel'

it('período começado conta inteiro, e o mínimo é um', () => {
  // [período, retirada, até, quantos] contados no calendário
  for (const [p, de, ate, n] of [
    ['dia', '2026-03-10', '2026-03-10', 1], ['dia', '2026-03-10', '2026-03-11', 1], ['dia', '2026-03-10', '2026-03-15', 5],
    ['semana', '2026-03-02', '2026-03-09', 1], ['semana', '2026-03-02', '2026-03-10', 2], ['quinzena', '2026-03-01', '2026-03-16', 1], ['quinzena', '2026-03-01', '2026-03-17', 2],
    ['mes', '2026-01-01', '2026-02-01', 1], ['mes', '2026-01-01', '2026-02-02', 2], ['mes', '2026-01-31', '2026-02-28', 1], ['mes', '2026-01-31', '2026-03-01', 2],
    ['mes', '2025-12-15', '2026-01-15', 1], ['mes', '2025-12-15', '2026-01-16', 2], ['mes', '2026-01-10', '2026-01-20', 1], ['dia', '2026-03-10', '2026-03-09', 0],
  ] as const) expect(periodos(p, de, ate), `${p} ${de} ${ate}`).toBe(n)
  expect(custoAluguel(9000, 'dia', '2026-03-10', '2026-03-16')).toBe(54_000) // 6 diárias de R$ 90 = R$ 540
})

it('avisa 2 dias antes, no dia e no atraso; título nunca leva valor', () => {
  const hoje = '2026-03-10', e = (devolver_em: string, x: Partial<Aluguel> = {}): Aluguel => ({ id: '1', nome: 'Betoneira', locadora: 'Loja', devolver_em, devolvido_em: null, valor_centavos: 9000, periodo: 'dia', ...x })
  const t = (a: Aluguel) => avisosDeAluguel([a], hoje)[0]
  expect(t(e('2026-03-13'))).toBeUndefined()
  expect(t(e('2026-03-12')).titulo).toBe('Devolver em 2 dias: Betoneira')
  expect(t(e('2026-03-11')).titulo).toBe('Devolver amanhã: Betoneira')
  expect(t(e(hoje)).titulo).toBe('Devolver hoje: Betoneira')
  expect(t(e('2026-03-09'))).toMatchObject({ nivel: 'urgente', titulo: 'Devolução atrasada: Betoneira', detalhe: expect.stringMatching(/há 1 dia\. O aluguel custa R\$\s90,00 por dia\./) })
  expect(t(e('2026-03-08')).chave).not.toBe(t(e('2026-03-09')).chave) // mudou a data, avisa de novo
  expect(t(e('2026-03-01', { devolvido_em: hoje })).titulo).toBe('Falta acertar o aluguel: Betoneira')
  const campo = { valor_centavos: undefined, periodo: undefined }
  expect(JSON.stringify(t(e('2026-03-09', campo)))).not.toMatch(/R\$|custa/)
  expect(t(e('2026-03-01', { devolvido_em: hoje, ...campo }))).toBeUndefined()
})
