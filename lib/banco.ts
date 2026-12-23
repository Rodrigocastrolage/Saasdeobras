import path from 'node:path'
import { conexao } from '@/banco/conexao.mjs'
import { migrar } from '@/banco/migrar.mjs'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Linha = Record<string, any>
export type Consulta = <T = Linha>(sql: string, params?: unknown[]) => Promise<T[]>
type Motor = { tx<T>(fn: (q: Consulta) => Promise<T>): Promise<T> }

// Datas ficam como 'AAAA-MM-DD' e números como number (centavos cabem com folga em 2^53).
const DATE = 1082, INT8 = 20, NUMERIC = 1700

async function motorPostgres(url: string): Promise<Motor> {
  const { default: pg } = await import('pg')
  pg.types.setTypeParser(DATE, (v) => v)
  pg.types.setTypeParser(INT8, Number)
  pg.types.setTypeParser(NUMERIC, Number)
  const pool = new pg.Pool({ ...conexao(url), max: Number(process.env.DATABASE_POOL ?? 5), connectionTimeoutMillis: 10_000 })
  pool.on('error', (e) => console.error('[banco] conexão ociosa caiu:', e.message))
  return {
    async tx(fn) {
      const c = await pool.connect()
      let quebrada: Error | undefined
      try {
        await c.query('begin')
        const r = await fn(async (sql, params) => (await c.query(sql, params)).rows)
        await c.query('commit')
        return r
      } catch (e) {
        // Se nem o rollback funciona, a conexão é descartada: nunca volta ao pool com o papel trocado.
        await c.query('rollback').catch((f) => { quebrada = f })
        throw e
      } finally {
        c.release(quebrada)
      }
    },
  }
}

async function motorEmbutido(pasta?: string): Promise<Motor> {
  const { PGlite } = await import('@electric-sql/pglite')
  const { mkdir } = await import('node:fs/promises')
  if (pasta) await mkdir(path.dirname(pasta), { recursive: true })
  const db = new PGlite(pasta)
  // Conversores vão em cada consulta: os passados ao construtor são ignorados por esta versão.
  const opcoes = { parsers: { [DATE]: (v: string) => v, [INT8]: Number, [NUMERIC]: Number } }
  await migrar({
    exec: (sql: string) => db.exec(sql),
    consultar: async (sql: string) => (await db.query(sql)).rows as Linha[],
  })
  return {
    tx: (fn) => db.transaction((t) => fn(async <T,>(sql: string, params?: unknown[]) => (await t.query(sql, params, opcoes)).rows as T[])) as never,
  }
}

const g = globalThis as { __motor?: Promise<Motor> }
function motor() {
  return (g.__motor ??= (() => {
    const url = process.env.DATABASE_URL
    if (url) return motorPostgres(url)
    if (process.env.NODE_ENV === 'production' && !process.env.BANCO_EMBUTIDO)
      throw new Error('DATABASE_URL não configurada em produção.')
    return motorEmbutido(process.env.NODE_ENV === 'test' ? undefined : path.join(process.cwd(), '.dados', 'pg'))
  })())
}

/** Acesso irrestrito. Use SÓ para contas (login, sessão, convite, limites) e sempre filtrando empresa_id à mão. */
export async function sistema<T>(fn: (q: Consulta) => Promise<T>): Promise<T> {
  return (await motor()).tx(fn)
}

/** Acesso normal: o próprio banco só mostra e grava linhas da empresa do usuário. */
export async function comEmpresa<T>(u: { id: string; empresa_id: string }, fn: (q: Consulta) => Promise<T>): Promise<T> {
  return (await motor()).tx(async (q) => {
    await q(`select set_config('app.empresa_id', $1, true), set_config('app.usuario_id', $2, true)`, [u.empresa_id, u.id])
    await q('set local role obra_app')
    return fn(q)
  })
}
