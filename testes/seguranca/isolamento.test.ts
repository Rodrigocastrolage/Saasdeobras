import { beforeAll, describe, expect, it } from 'vitest'
import { comEmpresa, sistema } from '@/lib/banco'
import { criarObraExemplo } from '@/lib/exemplo'
import { analisarObra, buscarObra, listarObras } from '@/lib/obra'

// Prova que o BANCO separa as empresas, mesmo se uma consulta do app esquecer o filtro.
type U = { id: string; empresa_id: string }
let a: U, b: U, a2: U, obraA: string, obraB: string

const criar = (nome: string, empresa?: string) => sistema(async (q) => {
  const e = empresa ?? (await q('insert into empresas (nome) values ($1) returning id', [nome]))[0].id
  const [u] = await q<U>(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,$2,$3,'segredo','admin') returning id, empresa_id`, [e, nome, `${nome}@teste.com`])
  return u
})

beforeAll(async () => {
  a = await criar('a'); b = await criar('b'); a2 = await criar('a2', a.empresa_id)
  obraA = await comEmpresa(a, criarObraExemplo)
  obraB = await comEmpresa(b, criarObraExemplo)
})

const TABELAS = ['obras', 'etapas', 'progresso_diario', 'materiais', 'movimentos', 'lancamentos', 'diarios', 'fotos', 'conversas', 'mensagens',
  'contas', 'trabalhadores', 'presencas', 'empreitas', 'cotacoes', 'cotacao_itens', 'propostas', 'proposta_precos', 'inscricoes_push', 'avisos_enviados', 'equipamentos', 'equipamento_locais', 'vales']

describe('isolamento entre empresas', () => {
  it.each(TABELAS)('%s: ninguém lê linha de outra empresa', async (t) => {
    const l = await comEmpresa(a, (q) => q(`select empresa_id from ${t}`))
    expect(l.every((x) => x.empresa_id === a.empresa_id)).toBe(true)
  })
  it.each(TABELAS)('%s: tem RLS ligada', async (t) => {
    const [r] = await sistema((q) => q('select relrowsecurity as rls from pg_class where relname = $1', [t]))
    expect(r.rls).toBe(true)
  })
  it('toda tabela do banco tem RLS (tabela nova sem regra quebra este teste)', async () => {
    const sem = await sistema((q) => q(`select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and relkind = 'r' and not relrowsecurity`))
    expect(sem).toEqual([])
  })
  it('id de obra alheia parece não existir', async () => {
    expect(await comEmpresa(a, (q) => buscarObra(q, obraB))).toBeNull()
    expect((await comEmpresa(a, listarObras)).map((o) => o.id)).toEqual([obraA])
  })
  it('update e delete não alcançam outra empresa', async () => {
    expect(await comEmpresa(a, (q) => q(`update obras set nome = 'x' where id = $1 returning id`, [obraB]))).toEqual([])
    expect(await comEmpresa(a, (q) => q('delete from obras where id = $1 returning id', [obraB]))).toEqual([])
  })
  it('não insere em nome de outra empresa nem pendura registro em obra alheia', async () => {
    await expect(comEmpresa(a, (q) => q(`insert into lancamentos (empresa_id, obra_id, tipo, categoria, descricao, valor_centavos, data) values ($1,$2,'gasto','outros','x',1,'2026-01-01')`, [b.empresa_id, obraB]))).rejects.toThrow()
    await expect(comEmpresa(a, (q) => q(`insert into lancamentos (obra_id, tipo, categoria, descricao, valor_centavos, data) values ($1,'gasto','outros','x',1,'2026-01-01')`, [obraB]))).rejects.toThrow()
  })
  it('não muda registro próprio para outra empresa', async () => {
    await expect(comEmpresa(a, (q) => q('update obras set empresa_id = $1 where id = $2', [b.empresa_id, obraA]))).rejects.toThrow()
  })
  it('o papel do app não lê senha, sessão, convite nem auditoria', async () => {
    for (const sql of ['select senha_hash from usuarios', 'select * from sessoes', 'select * from convites', 'select * from auditoria', 'select * from limites', `update usuarios set papel = 'admin'`])
      await expect(comEmpresa(a, (q) => q(sql)), sql).rejects.toThrow()
    expect((await comEmpresa(a, (q) => q('select id, email from usuarios'))).length).toBe(2)
  })
  it('conversa com a IA é particular até entre colegas', async () => {
    const [c] = await comEmpresa(a, (q) => q(`insert into conversas (titulo, financeiro) values ('minha', true) returning id`))
    await comEmpresa(a, (q) => q(`insert into mensagens (conversa_id, papel, conteudo) values ($1,'user','oi')`, [c.id]))
    expect(await comEmpresa(a2, (q) => q('select * from conversas'))).toEqual([])
    expect(await comEmpresa(a2, (q) => q('select * from mensagens'))).toEqual([])
    await expect(comEmpresa(a2, (q) => q(`insert into mensagens (conversa_id, papel, conteudo) values ($1,'user','x')`, [c.id]))).rejects.toThrow()
  })
  it('o papel não vaza para a transação seguinte', async () => {
    await comEmpresa(a, (q) => q('select 1'))
    const [r] = await sistema((q) => q(`select current_user as u, coalesce(current_setting('app.empresa_id', true), '') as e`))
    expect(r.u).not.toBe('obra_app')
    expect(r.e).toBe('')
  })
})

it('obra de exemplo gera previsão e dicas coerentes', async () => {
  const { analise } = await comEmpresa(a, async (q) => analisarObra(q, (await buscarObra(q, obraA))!))
  expect(analise.progresso).toBeGreaterThan(30)
  expect(analise.fim_estimado).not.toBeNull()
  expect(analise.materiais.every((m) => m.comprado >= m.consumido + m.perdido)).toBe(true)
  expect(analise.dicas.length).toBeGreaterThan(3)
})
