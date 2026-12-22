import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import Historico from '@/app/app/obras/[id]/historico/page'
import { comEmpresa, sistema } from '@/lib/banco'

const sessao = vi.hoisted(() => ({ u: null as null | { papel: string } }))
vi.mock('@/lib/sessao', () => ({ exigir: async () => sessao.u }))

type Busca = Record<string, string | string[] | undefined>
const abrir = async (id: string, busca: Busca = {}) =>
  renderToStaticMarkup(await Historico({ params: Promise.resolve({ id }), searchParams: Promise.resolve(busca) }))

const HOSTIL = '<img src=x onerror=alert(1)><script>alert(1)</script>'
async function preparar(nome: string) {
  const [e] = await sistema((q) => q('insert into empresas (nome) values ($1) returning id', [nome]))
  const [p] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x',$2,'x','admin') returning id`, [e.id, `${nome}@teste.com`]))
  const u = { id: p.id as string, empresa_id: e.id as string, empresa: nome, nome: 'x', email: 'x' }
  // Cada obra leva a própria marca em todo texto: se aparecer em outra tela, vazou.
  const obra = (marca: string) => comEmpresa(u, async (q) => {
    const [o] = await q(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) values ($1,'2026-01-01','2026-12-01',1000) returning id`, [`obra ${marca}`])
    const [m] = await q(`insert into materiais (obra_id, nome, unidade) values ($1,$2,'un') returning id`, [o.id, `material ${marca} ${HOSTIL}`])
    for (const [tipo, total, data] of [['compra', 111_111, '2026-02-10'], ['compra', 222_222, '2026-03-10'], ['consumo', null, '2026-03-11'], ['perda', null, '2026-03-12']])
      await q(`insert into movimentos (obra_id, material_id, tipo, quantidade, total_centavos, fornecedor, data) values ($1,$2,$3,10,$4,$5,$6)`, [o.id, m.id, tipo, total, tipo === 'compra' ? `SEGREDO fornecedor ${marca} ${HOSTIL}` : '', data])
    await q(`insert into lancamentos (obra_id, tipo, categoria, descricao, valor_centavos, data) values ($1,'gasto','outros',$2,333333,'2026-03-13')`, [o.id, `SEGREDO lancamento ${marca} ${HOSTIL}`])
    const [d] = await q(`insert into diarios (obra_id, data, clima_manha, clima_tarde, atividades, ocorrencias) values ($1,'2026-03-14','sol','sol',$2,$2) returning id`, [o.id, `diario ${marca} ${HOSTIL}`])
    const [f] = await q(`insert into fotos (diario_id, mime, dados) values ($1,'image/png','\\x00') returning id`, [d.id])
    await q(`insert into progresso_diario (obra_id, data, progresso) values ($1,'2026-03-15',10)`, [o.id])
    return { id: o.id as string, foto: f.id as string }
  })
  return { u, obra }
}

// Datas em que só houve dinheiro (10/02, 10/03, 13/03) também não podem aparecer para campo.
const DINHEIRO = /SEGREDO|R\$|Compra|Preço|subiu|1\.111|2\.222|3\.333|2026-02-10|2026-03-10|2026-03-13|dinheiro/i
const BUSCAS: Busca[] = [
  { ver: 'dinheiro' }, { ver: ['dinheiro'] }, { ver: ['material', 'dinheiro'] }, { ver: 'material' }, { ver: 'DINHEIRO' }, { ver: 'dinheiro ' },
  { ver: '__proto__' }, { ver: 'constructor' }, JSON.parse('{"__proto__":{"ver":"dinheiro"},"valores":"true","papel":"admin"}'),
  { antes: ['2026-03-20', '2026-01-01'] }, { antes: '2026-02-31' }, { antes: '0000-01-01' }, { antes: '99999-01-01' }, { antes: 'infinity' },
  { antes: '2026-03-20\0' }, { antes: "2026-03-20' or 1=1 --" }, { antes: '2100-12-31', ver: 'dinheiro' }, { antes: '2000-01-01' }, { antes: '' },
]

it('linha do tempo: campo não recebe dinheiro com endereço adulterado, e nada quebra', async () => {
  const { u, obra } = await preparar('hist-campo')
  const { id } = await obra('A')
  sessao.u = { ...u, papel: 'admin' }
  expect(await abrir(id, { ver: 'dinheiro' })).toContain('SEGREDO lancamento A') // controle
  expect(await abrir(id, { ver: 'material' })).toMatch(/SEGREDO fornecedor A[^]*Preço|Preço[^]*SEGREDO fornecedor A/)
  for (const busca of BUSCAS) await expect(abrir(id, busca), JSON.stringify(busca)).resolves.toContain('Linha do tempo')

  sessao.u = { ...u, papel: 'campo' }
  for (const busca of [{}, ...BUSCAS]) expect((await abrir(id, busca)).match(DINHEIRO)?.[0], JSON.stringify(busca)).toBeUndefined()
})

it('linha do tempo: só mostra a própria obra, e a de outra empresa não abre', async () => {
  const a = await preparar('hist-a'), b = await preparar('hist-b')
  const a1 = await a.obra('A1'), a2 = await a.obra('A2'), b1 = await b.obra('B1')
  sessao.u = { ...a.u, papel: 'admin' }
  for (const ver of [undefined, 'diario', 'material', 'dinheiro', 'avanco']) {
    const s = await abrir(a1.id, { ver })
    expect(s).toContain('obra A1')
    expect(s, ver).not.toMatch(/ (A2|B1) /)
    for (const f of [a2.foto, b1.foto]) expect(s).not.toContain(f)
  }
  expect(await abrir(a1.id)).toContain(a1.foto)
  for (const id of [b1.id, `${a1.id}' or 1=1 --`, 'x']) await expect(abrir(id)).rejects.toThrow(/404|NOT_FOUND/)
})

it('linha do tempo: texto digitado não vira HTML', async () => {
  const { u, obra } = await preparar('hist-html')
  const { id } = await obra('H')
  sessao.u = { ...u, papel: 'admin' }
  const s = await abrir(id)
  expect(s).toContain('&lt;script&gt;')
  expect(s).not.toMatch(/<script|<img src="?x/)
})

it('linha do tempo: a paginação não conta ao campo em que dias houve compra ou gasto', async () => {
  const { u, obra } = await preparar('hist-paginas')
  const { id } = await obra('P')
  await comEmpresa(u, async (q) => {
    await q(`insert into movimentos (obra_id, material_id, tipo, quantidade, total_centavos, data)
      select $1, (select id from materiais where obra_id = $1), 'compra', 1, 100, d from generate_series('2026-04-01'::date, '2026-05-20', '1 day') d`, [id])
    await q(`insert into lancamentos (obra_id, tipo, categoria, descricao, valor_centavos, data)
      select $1, 'gasto', 'outros', 'x', 100, d from generate_series('2026-04-01'::date, '2026-05-20', '1 day') d`, [id])
  })
  sessao.u = { ...u, papel: 'admin' }
  expect(await abrir(id)).toContain('Ver mais antigos') // controle
  sessao.u = { ...u, papel: 'campo' }
  const s = await abrir(id)
  expect(s).not.toMatch(/Ver mais antigos|2026-0[45]/)
  expect(s).toContain('diario P') // os registros do campo não são empurrados para outra página
})

it('linha do tempo: dia lotado não derruba a página, avisa o corte e o contador não chega ao campo', async () => {
  const { u, obra } = await preparar('hist-lotado')
  const { id } = await obra('L')
  await comEmpresa(u, async (q) => {
    // Preço muda só na última compra; a anterior a cada uma mostrada pode estar entre as cortadas.
    await q(`insert into movimentos (obra_id, material_id, tipo, quantidade, total_centavos, data, criado_em)
      select $1, (select id from materiais where obra_id = $1), 'compra', 1, case when n > 4950 then 20000 else 10000 end, '2026-04-01', '2026-04-01'::timestamptz + n * interval '1 second' from generate_series(1, 5000) n`, [id])
    await q(`insert into lancamentos (obra_id, tipo, categoria, descricao, valor_centavos, data) select $1, 'gasto', 'outros', 'x', 100, '2026-04-01' from generate_series(1, 5000)`, [id])
  })
  sessao.u = { ...u, papel: 'admin' }
  const s = await abrir(id)
  expect(s.match(/E mais 4\.950 neste dia/g)).toHaveLength(2)
  expect(s.length).toBeLessThan(200_000)
  // A mais antiga das 50 mostradas dobrou de preço em relação à primeira cortada.
  expect(s.match(/Preço subiu 100%/g)?.length).toBe(2) // essa e a de março, criada em preparar()
  sessao.u = { ...u, papel: 'campo' }
  for (const busca of [{}, ...BUSCAS]) expect(await abrir(id, busca), JSON.stringify(busca)).not.toMatch(/E mais|4\.950|2026-04|Veja o total|SEGREDO|R\$/)
})
