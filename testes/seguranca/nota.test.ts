import { expect, it, vi } from 'vitest'
import { lancarNota } from '@/acoes/obras'
import { POST } from '@/app/api/nota/route'
import { comEmpresa, sistema } from '@/lib/banco'
import { lerNotaXml, lerXml, sugerirMateriais, type NotaParaConferir } from '@/lib/nota'
import type { Usuario } from '@/lib/permissoes'
import { nfe } from '../nota-exemplo'

const sessao = vi.hoisted(() => ({ u: null as unknown }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/sessao', () => ({ usuarioAtual: async () => sessao.u }))

async function preparar(nome: string) {
  const [e] = await sistema((q) => q('insert into empresas (nome) values ($1) returning id', [nome]))
  const [p] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x',$2,'x','admin') returning id`, [e.id, `${nome}@teste.com`]))
  const u: Usuario = { id: p.id, empresa_id: e.id, empresa: nome, nome: 'x', email: 'x', papel: 'admin' }
  const [obra, tijolo] = await comEmpresa(u, async (q) => {
    const [o] = await q(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) values ('o','2026-01-01','2026-12-01',1000) returning id`)
    const [m] = await q(`insert into materiais (obra_id, nome, unidade) values ($1,'Tijolo cerâmico','un') returning id`, [o.id])
    return [o.id as string, m.id as string]
  })
  const movimentos = () => comEmpresa(u, (q) => q('select m.nome, m.unidade, v.quantidade, v.total_centavos, v.nota from movimentos v join materiais m on m.id = v.material_id order by v.data, m.nome'))
  return { u, obra, tijolo, movimentos }
}
const ler = (obra: string, corpo: BodyInit, origem = 'https://app.com') =>
  POST(new Request(`https://app.com/api/nota?obra=${obra}`, { method: 'POST', body: corpo, headers: { origin: origem, host: 'app.com' } }))
const lancar = (obra: string, n: { identidade: string }, itens: object[], extra: Record<string, string> = {}) => {
  const f = new FormData()
  for (const [k, v] of Object.entries({ obra_id: obra, nota: n.identidade, fornecedor: 'Olaria', data: '2026-01-10', itens: JSON.stringify(itens), ...extra })) f.set(k, v)
  return lancarNota(null, f)
}
const linha = (p: object) => ({ material: 'novo', descricao: 'x', nome: 'x', unidade: 'un', quantidade: '1', total: '1', ...p })

it('da nota ao aviso de preço: lê, sugere, lança, reconhece a repetida e lembra da escolha', async () => {
  const a = await preparar('nota-fluxo')
  sessao.u = a.u
  const r = await ler(a.obra, nfe())
  expect(r.status).toBe(200)
  const n: NotaParaConferir = await r.json()
  expect(n.sugestoes).toEqual([a.tijolo, null])
  expect(await a.movimentos()).toEqual([]) // ler não grava nada

  const itens = [linha({ material: a.tijolo, descricao: n.itens[0].descricao, quantidade: '30000', total: '60000' }), linha({ descricao: n.itens[1].descricao, nome: 'Cimento', unidade: 'saco', quantidade: '100', total: '4295,5' })]
  expect(await lancar(a.obra, n, itens)).toEqual({ ok: 'Nota lançada: 2 compras.', alerta: undefined })
  expect(await a.movimentos()).toEqual([
    { nome: 'Cimento', unidade: 'saco', quantidade: 100, total_centavos: 429_550, nota: n.identidade }, { nome: 'Tijolo cerâmico', unidade: 'un', quantidade: 30_000, total_centavos: 6_000_000, nota: n.identidade }])

  const outra: NotaParaConferir = await (await ler(a.obra, nfe())).json()
  expect(outra.repetida).toBe('10/01/2026')
  expect(outra.sugestoes.every(Boolean)).toBe(true) // agora lembra do cimento também
  expect((await lancar(a.obra, n, itens))?.erro).toMatch(/já foi lançada/)
  expect(await a.movimentos()).toHaveLength(2)

  // 60 mil → 70 mil nos mesmos 30 mil tijolos, em duas linhas da mesma nota: uma compra só, +16,7%
  const meia = linha({ material: a.tijolo, quantidade: '15000', total: '35000' })
  const cara = await lancar(a.obra, { identidade: 'x/2' }, [meia, meia], { data: '2026-02-10' })
  expect(cara?.ok).toBe('Nota lançada: 1 compra.')
  expect(cara?.alerta).toMatch(/subiu 16,7%.*10\.000,00 a mais/)
})

it('campo, estranho e outra empresa não leem nem lançam nota', async () => {
  const a = await preparar('nota-a'), b = await preparar('nota-b')
  sessao.u = null
  expect((await ler(a.obra, nfe())).status).toBe(401)
  sessao.u = { ...a.u, papel: 'campo' }
  const negado = await ler(a.obra, nfe())
  expect([negado.status, await negado.text()]).toEqual([403, expect.not.stringMatching(/60000|Olaria/)])
  expect((await lancar(a.obra, { identidade: '' }, [linha({})]))?.erro).toMatch(/permissão/)
  sessao.u = a.u
  expect((await ler(a.obra, nfe(), 'https://mal.com')).status).toBe(403)
  sessao.u = b.u
  expect((await ler(a.obra, nfe())).status).toBe(404)
  expect((await lancar(a.obra, { identidade: '' }, [linha({})]))?.erro).toBeTruthy()
  // Obra própria com material alheio: recusa e desfaz tudo, inclusive o item bom.
  expect((await lancar(b.obra, { identidade: '' }, [linha({}), linha({ material: a.tijolo })]))?.erro).toMatch(/não encontrado/)
  expect([await a.movimentos(), await b.movimentos()]).toEqual([[], []])
  expect(await comEmpresa(b.u, (q) => q('select nome from materiais'))).toEqual([{ nome: 'Tijolo cerâmico' }])
})

it('lançamento adulterado é recusado', async () => {
  const a = await preparar('nota-ruim')
  sessao.u = a.u
  for (const itens of ['{', '{}', '[]', 'null', JSON.stringify([linha({ quantidade: '-1' })]), JSON.stringify([linha({ quantidade: 5 })]), JSON.stringify([linha({ total: 'NaN' })]), JSON.stringify([linha({ material: 'x' })]), JSON.stringify([linha({ nome: ' ' })]), JSON.stringify(Array(301).fill(linha({})))])
    expect((await lancar(a.obra, { identidade: '' }, [], { itens }))?.erro, itens.slice(0, 60)).toBeTruthy()
  expect((await lancar(a.obra, { identidade: '' }, Array(300).fill(linha({ quantidade: '1000000000' }))))?.erro).toMatch(/passou do limite/)
  expect(await a.movimentos()).toEqual([])
  expect((await lancar(a.obra, { identidade: '' }, [linha({ nome: 'a\0b' })]))?.ok).toBeTruthy()
})

it('nota sem número: reenviar a mesma leitura não lança duas vezes', async () => {
  const a = await preparar('nota-sem-numero')
  sessao.u = a.u
  const n: NotaParaConferir = await (await ler(a.obra, nfe().replace(/<nNF>.*?<\/nNF>|<protNFe>.*<\/protNFe>| Id="NFe\d+"/g, ''))).json()
  expect(n.identidade).toMatch(/^leitura\//)
  const r = await Promise.all([1, 2, 3].map(() => lancar(a.obra, n, [linha({})])))
  expect(r.filter((x) => x?.ok)).toHaveLength(1)
  expect(await a.movimentos()).toHaveLength(1)
})

it('sugerir material não prende o servidor, mesmo com nomes feitos para isso', () => {
  // Todos começam igual (nada é descartado cedo) e cada material traz palavras só dele.
  const letras = (n: number) => String(n).replace(/\d/g, (d) => 'abcdefghij'[Number(d)])
  const nome = (i: number) => Array.from({ length: 20 }, (_, k) => `aaaaaaaaaaaa${letras(i * 20 + k + 100_000)}`).join(' ') + ' 1 2 3 4 5 6'
  for (const total of [1000, 10_000]) for (const comeco of ['', 'aaa ']) {
    const materiais = Array.from({ length: total }, (_, i) => ({ id: String(i), nome: nome(i), unidade: 'un', etapa: null }))
    const itens = Array.from({ length: 300 }, (_, i) => comeco + nome(i)), inicio = performance.now()
    sugerirMateriais(itens, materiais, new Map())
    expect(performance.now() - inicio, String(total)).toBeLessThan(1500)
  }
})

it('arquivo hostil: sem DTD, sem entidade, sem travar, e só os tipos aceitos', async () => {
  const a = await preparar('nota-hostil')
  sessao.u = a.u
  const xxe = '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]>' + nfe().replace(/<\?xml.*?\?>/, '')
  expect((await ler(a.obra, xxe)).status).toBe(422)
  expect((await ler(a.obra, 'MZ executável')).status).toBe(415)
  expect((await ler(a.obra, '<' + 'a'.repeat(1024 * 1024 + 5))).status).toBe(413)
  expect((await ler(a.obra, Buffer.from('%PDF-1.7 x'))).status).toBe(503) // sem chave da IA não tenta
  const n = lerNotaXml(nfe().replace('TIJ CER', '&lt;script&gt;'))
  expect(n.itens[0].descricao).toContain('<script>') // vira texto; quem exibe é o React
  for (const t of ['<a>'.repeat(300_000), '<!--'.repeat(250_000), '<a '.repeat(300_000), '&'.repeat(1_000_000), `<a>${'&#x1;'.repeat(200_000)}</a>`, `<a${' '.repeat(1_000_000)}>`]) {
    const inicio = performance.now()
    try { lerXml(t) } catch { /* recusar é certo */ }
    expect(performance.now() - inicio, t.slice(0, 8)).toBeLessThan(1500)
  }
})
