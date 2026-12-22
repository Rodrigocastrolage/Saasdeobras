// Plano B para o dono que perdeu a senha: gera um link de uso único, direto no banco de produção.
// Uso: DATABASE_URL=... node scripts/redefinir-senha.mjs email@empresa.com
import { createHash, randomBytes } from 'node:crypto'
import pg from 'pg'
import { conexao } from '../banco/conexao.mjs'

const email = process.argv[2]?.trim().toLowerCase()
if (!email || !process.env.DATABASE_URL) {
  console.error('Uso: DATABASE_URL=... node scripts/redefinir-senha.mjs email@empresa.com')
  process.exit(1)
}
const c = new pg.Client(conexao(process.env.DATABASE_URL))
await c.connect()
try {
  const token = randomBytes(32).toString('base64url')
  const r = await c.query(
    `insert into convites (token_hash, empresa_id, email, papel, usuario_id, expira_em)
     select $1, empresa_id, email, papel, id, now() + interval '1 hour' from usuarios where email = $2 and ativo`,
    [createHash('sha256').update(token).digest('hex'), email])
  console.log(r.rowCount ? `Link válido por 1 hora: ${process.env.APP_URL ?? ''}/convite/${token}` : 'Nenhum usuário ativo com esse e-mail.')
} finally {
  await c.end()
}
