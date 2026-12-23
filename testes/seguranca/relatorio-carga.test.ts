import { expect, it } from 'vitest'
import { gerarPdf } from '@/lib/relatorio-pdf'
import type { DadosRelatorio } from '@/lib/relatorio'

// O PDF é montado sem pausa: enquanto roda, ninguém mais é atendido. O diário é escrito até pelo perfil campo.
const comDiario = (t: string): DadosRelatorio => ({
  obra: { nome: 'Obra', endereco: '', situacao: 'andamento', fim_previsto: '2027-01-01' }, de: '2026-01-01', ate: '2026-03-01', mensagem: '',
  diarios: Array.from({ length: 60 }, (_, i) => ({ id: String(i), data: '2026-01-01', clima_manha: 'sol', clima_tarde: 'sol', praticavel: true, equipe: 1, atividades: t, ocorrencias: t })),
  dias: { total: 60, parados: 0 }, fotos: [], pronta: false, progresso: 10, avanco: null, previsao: null, etapas: [], dinheiro: null,
})

it.each([['palavra sem espaço', '@'.repeat(4000)], ['uma letra por linha', 'a\n'.repeat(2000)],
  ...['« ', '(', '“', '.', '/', ' ', 'a\u00ad', 'a ', 'WWWWWWWWWWWW '].map((t) => [`repetição de ${JSON.stringify(t)}`, t.repeat(4000).slice(0, 4000)])])('60 dias de diário hostil não prendem o servidor: %s', async (_, t) => {
  const inicio = performance.now()
  const pdf = await gerarPdf(comDiario(t), 'Empresa')
  expect(performance.now() - inicio).toBeLessThan(3000)
  expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)!.length).toBeLessThan(200)
}, 60_000)
