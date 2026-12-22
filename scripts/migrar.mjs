import pg from 'pg'
import { conexao } from '../banco/conexao.mjs'
import { migrar } from '../banco/migrar.mjs'

if (!process.env.DATABASE_URL) {
  console.error('Defina DATABASE_URL. (Em desenvolvimento, sem ela, o banco embutido migra sozinho.)')
  process.exit(1)
}
const cliente = new pg.Client(conexao(process.env.DATABASE_URL))
await cliente.connect()
try {
  const novas = await migrar({
    exec: (sql) => cliente.query(sql),
    consultar: async (sql) => (await cliente.query(sql)).rows,
  })
  console.log(novas.length ? `Aplicadas: ${novas.join(', ')}` : 'Banco já está atualizado.')
} finally {
  await cliente.end()
}
