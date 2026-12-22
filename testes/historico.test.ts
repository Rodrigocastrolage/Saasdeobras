import { expect, it } from 'vitest'
import { comEmpresa, sistema } from '@/lib/banco'
import { lerFiltro, listarHistoricoDaObra, type Assunto } from '@/lib/historico'
import type { Obra } from '@/lib/previsao'

const HOJE = '2026-03-31'
async function preparar(nome: string) {
  const [e] = await sistema((q) => q('insert into empresas (nome) values ($1) returning id', [nome]))
  const [p] = await sistema((q) => q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,'x',$2,'x','admin') returning id`, [e.id, `${nome}@teste.com`]))
  const u = { id: p.id as string, empresa_id: e.id as string }
  const nova = () => comEmpresa(u, async (q) => (await q<Obra>(`insert into obras (nome, inicio, fim_previsto, orcamento_centavos) values ('o','2026-01-01','2026-12-01',1000) returning *`))[0])
  const ver = (obra: Obra, o: { valores?: boolean; ver?: Assunto | null; antes?: string | null } = {}) =>
    comEmpresa(u, (q) => listarHistoricoDaObra(q, obra, { valores: true, ver: null, antes: null, hoje: HOJE, ...o }))
  return { u, nova, ver }
}

it('junta diário, material, dinheiro e avanço, do mais novo ao mais antigo, só daquela obra', async () => {
  const { u, nova, ver } = await preparar('historico')
  const obra = await nova(), vizinha = await nova()
  await comEmpresa(u, async (q) => {
    for (const [o, preco] of [[obra, 6_000_000], [vizinha, 100]] as const) {
      const [m] = await q(`insert into materiais (obra_id, nome, unidade) values ($1,'Tijolo','un') returning id`, [o.id])
      const mov = (tipo: string, qtd: number, total: number | null, data: string) => q('insert into movimentos (obra_id, material_id, tipo, quantidade, total_centavos, data) values ($1,$2,$3,$4,$5,$6)', [o.id, m.id, tipo, qtd, total, data])
      await mov('compra', 30_000, preco, '2026-02-10')
      if (o !== obra) continue
      await mov('compra', 100, 0, '2026-02-20') // doação: não entra na comparação
      await mov('compra', 30_000, 7_000_000, '2026-03-10')
      await mov('consumo', 200, null, '2026-03-12'); await mov('consumo', 300, null, '2026-03-12'); await mov('perda', 10, null, '2026-03-12')
    }
    await q(`insert into lancamentos (obra_id, tipo, categoria, descricao, valor_centavos, data) values ($1,'aporte','aporte','Entrada do cliente',500000,'2026-01-05')`, [obra.id])
    await q(`insert into diarios (obra_id, data, clima_manha, clima_tarde, praticavel, equipe, atividades) values ($1,'2026-03-15','chuva','chuva',false,1,'Limpeza')`, [obra.id])
    for (const [d, p, base] of [['2026-01-02', 0, true], ['2026-02-01', 10, false], ['2026-02-05', 10, false], ['2026-03-20', 8, true]])
      await q('insert into progresso_diario (obra_id, data, progresso, base) values ($1,$2,$3,$4)', [obra.id, d, p, base])
  })
  const { eventos, proxima } = await ver(obra)
  expect(eventos.map((e) => `${e.data} ${e.titulo}`)).toEqual([
    '2026-03-20 Cronograma ajustado', '2026-03-15 1 pessoa na obra', '2026-03-12 Material usado', '2026-03-12 Material perdido',
    '2026-03-10 Compra de Tijolo', '2026-02-20 Compra de Tijolo', '2026-02-10 Compra de Tijolo', '2026-02-01 Obra chegou a 10%',
    '2026-01-05 Entrada do cliente', '2026-01-02 Cronograma criado', '2026-01-01 Início da obra', // 05/02 repetiu 10%: não é notícia
  ])
  expect(proxima).toBeNull()
  // 2,00 → 2,3333 = +16,7%, pulando a doação e sem olhar o tijolo da obra vizinha
  expect(eventos.filter((e) => e.titulo.startsWith('Compra')).map((e) => e.aviso)).toEqual(['Preço subiu 16,7%', undefined, undefined])
  expect(eventos.find((e) => e.titulo === 'Material usado')!.detalhes).toEqual(['Tijolo: 500 un'])

  expect((await ver(obra, { ver: 'avanco' })).eventos.every((e) => e.assunto === 'avanco')).toBe(true)
  // Mesmo pedindo dinheiro direto, campo não recebe compra nem lançamento.
  expect((await ver(obra, { valores: false, ver: 'dinheiro' })).eventos).toEqual([])
  expect(JSON.stringify((await ver(obra, { valores: false })).eventos)).not.toMatch(/R\$|Compra|Preço|Entrada|valor/)
})

it('pagina de 30 em 30 dias sem repetir nem pular', async () => {
  const { u, nova, ver } = await preparar('historico-paginas')
  const obra = await nova()
  await comEmpresa(u, (q) => q(`insert into diarios (obra_id, data, clima_manha, clima_tarde, atividades) select $1, d, 'sol', 'sol', 'x' from generate_series('2026-01-02'::date, '2026-03-07', '1 day') d`, [obra.id]))
  const datas: string[] = []
  let antes: string | null = null, paginas = 0
  do { const r: Awaited<ReturnType<typeof ver>> = await ver(obra, { antes }); datas.push(...r.eventos.map((e) => e.data)); antes = r.proxima; paginas++ } while (antes)
  // 65 diários (30 de janeiro + 28 + 7) + início da obra = 66 dias → 30 + 30 + 6
  expect([paginas, datas.length, new Set(datas).size]).toEqual([3, 66, 66])
})

it('endereço adulterado é ignorado', () => {
  expect(lerFiltro({ ver: 'constructor', antes: "2026-02-31' or 1=1" }, true)).toEqual({ ver: null, antes: null })
  expect(lerFiltro({ ver: ['diario'], antes: ['2026-01-01'] }, true)).toEqual({ ver: null, antes: null })
  expect(lerFiltro({ ver: 'dinheiro', antes: '2026-01-01' }, false)).toEqual({ ver: null, antes: '2026-01-01' })
})

it('dia com lançamento demais mostra 50 e diz quantos faltam', async () => {
  const { u, nova, ver } = await preparar('historico-cheio')
  const obra = await nova()
  await comEmpresa(u, async (q) => {
    const [m] = await q(`insert into materiais (obra_id, nome, unidade) values ($1,'Tijolo','un') returning id`, [obra.id])
    await q(`insert into movimentos (obra_id, material_id, tipo, quantidade, total_centavos, data) select $1, $2, 'compra', 1, 100, '2026-02-01' from generate_series(1, 53)`, [obra.id, m.id])
    await q(`insert into lancamentos (obra_id, tipo, categoria, descricao, valor_centavos, data) select $1, 'gasto', 'outros', 'x', 100, '2026-02-01' from generate_series(1, 50)`, [obra.id])
  })
  const { eventos } = await ver(obra)
  const doDia = eventos.filter((e) => e.data === '2026-02-01')
  expect(doDia.filter((e) => e.valor).length).toBe(100) // 50 compras + 50 gastos
  expect(doDia.filter((e) => e.titulo.startsWith('E mais')).map((e) => e.titulo)).toEqual(['E mais 3 neste dia']) // 53 − 50
})
