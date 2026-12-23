import { writeFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { POST } from '@/app/api/relatorio/route'
import { comEmpresa, sistema } from '@/lib/banco'
import { criarObraExemplo } from '@/lib/exemplo'
import { buscarObra } from '@/lib/obra'
import type { Usuario } from '@/lib/permissoes'
import { avancoNoPeriodo, dadosDoRelatorio, type Opcoes } from '@/lib/relatorio'
import { gerarPdf, limpar } from '@/lib/relatorio-pdf'

const sessao = vi.hoisted(() => ({ u: null as unknown }))
vi.mock('@/lib/sessao', () => ({ usuarioAtual: async () => sessao.u }))

const TUDO: Opcoes = { dias: 30, mensagem: 'Olá', previsao: true, ocorrencias: true, valores: true, fotos: true }
const pedir = (obra: string, o: object = {}, origem = 'https://app.com') =>
  POST(new Request('https://app.com/api/relatorio', { method: 'POST', body: JSON.stringify({ obra, ...TUDO, ...o }), headers: { origin: origem, host: 'app.com' } }))
async function empresa(nome: string) {
  const [e] = await sistema((q) => q('insert into empresas (nome) values ($1) returning id', [nome]))
  const [p] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x',$2,'x','admin') returning id`, [e.id, `${nome}@teste.com`]))
  const u: Usuario = { id: p.id, empresa_id: e.id, empresa: nome, nome: 'x', email: 'x', papel: 'admin' }
  return { u, obra: await comEmpresa(u, criarObraExemplo) }
}

it('só entrega o relatório a quem pode, da própria empresa e do próprio site', async () => {
  const a = await empresa('rel-a'), b = await empresa('rel-b')
  sessao.u = null
  expect((await pedir(a.obra)).status).toBe(401)
  sessao.u = { ...a.u, papel: 'campo' }
  expect((await pedir(a.obra)).status).toBe(403)
  sessao.u = b.u
  expect((await pedir(a.obra)).status).toBe(404)
  sessao.u = a.u
  expect((await pedir(a.obra, {}, 'https://mau.com')).status).toBe(403)
  for (const ruim of [{ dias: 8 }, { obra: 'x' }, { mensagem: 'x'.repeat(1501) }, { valores: 'sim' }]) expect((await pedir(a.obra, ruim)).status, JSON.stringify(ruim)).toBe(400)
  const r = await pedir(a.obra)
  expect(r.headers.get('content-type')).toBe('application/pdf')
  expect(r.headers.get('cache-control')).toBe('no-store')
  expect(Buffer.from(await r.arrayBuffer()).toString('latin1', 0, 5)).toBe('%PDF-')
})

it('pedidos juntos: monta um relatório por empresa de cada vez', async () => {
  const { u, obra } = await empresa('rel-juntos')
  sessao.u = u
  const r = (await Promise.all(Array.from({ length: 6 }, () => pedir(obra)))).map((x) => x.status).sort()
  expect(r).toEqual([200, 429, 429, 429, 429, 429])
  expect((await pedir(obra)).status).toBe(200)
})

it('o que não foi marcado não entra nos dados do relatório', async () => {
  const { u, obra } = await empresa('rel-opcoes')
  const dados = (o: Partial<Opcoes>) => comEmpresa(u, async (q) => dadosDoRelatorio(q, (await buscarObra(q, obra))!, { ...TUDO, ...o }))
  const cheio = await dados({}), enxuto = await dados({ valores: false, ocorrencias: false, previsao: false })
  expect(cheio.dinheiro).toMatchObject({ orcamento: 38_000_000, recebido: 17_000_000 })
  expect(JSON.stringify(cheio)).toContain('Quebra de 70 blocos')
  expect(enxuto.dinheiro).toBeNull()
  expect(enxuto.previsao).toBeNull()
  expect(JSON.stringify(enxuto)).not.toMatch(/Quebra de 70 blocos|centavos|38000000/)
  // O diário da obra de exemplo tem registros de 1, 2, 3, 6 e 8 dias atrás: quatro caem nos últimos 7 dias, contando hoje.
  expect((await dados({ dias: 7 })).diarios).toHaveLength(4)
})

it('avanço do período só compara dias medidos com o mesmo cronograma', () => {
  const h = [{ data: '2026-01-01', progresso: 10, base: true }, { data: '2026-01-10', progresso: 18, base: false }, { data: '2026-01-20', progresso: 25, base: false }]
  expect(avancoNoPeriodo(h, 30, '2026-01-15')).toBe(12) // 30 - 18
  expect(avancoNoPeriodo(h, 30, '2025-12-01')).toBeNull()
  expect(avancoNoPeriodo([...h, { data: '2026-01-21', progresso: 5, base: true }], 30, '2026-01-15')).toBeNull()
})

it('texto e foto hostis não travam nem derrubam o PDF', async () => {
  const { u, obra } = await empresa('rel-hostil')
  await comEmpresa(u, async (q) => {
    const [d] = await q(`insert into diarios (obra_id, data, clima_manha, clima_tarde, equipe, atividades, ocorrencias) values ($1, current_date - 12, 'sol', 'sol', 1, $2, $3) returning id`,
      [obra, 'x'.repeat(4000), `${'linha\n'.repeat(660)}👷 fim`])
    // Começa como JPEG e o resto é lixo.
    await q(`insert into fotos (diario_id, mime, dados) values ($1, 'image/jpeg', $2)`, [d.id, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(5000)])])
  })
  const dados = await comEmpresa(u, async (q) => dadosDoRelatorio(q, (await buscarObra(q, obra))!, TUDO))
  expect(dados.fotos).toHaveLength(1)
  const inicio = performance.now()
  const pdf = await gerarPdf(dados, 'Empresa')
  expect(performance.now() - inicio).toBeLessThan(10_000)
  expect(pdf.length).toBeGreaterThan(3000)
  if (process.env.PDF_SAIDA) writeFileSync(process.env.PDF_SAIDA, pdf)
  expect(limpar('Ação 👷 m² “ok” − 5\u202f%')).toBe('Ação  m² “ok” - 5 %')
})
