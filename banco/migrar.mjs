import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

/** Aplica os .sql de ./banco em ordem, uma vez cada. `exec` roda SQL solto; `consultar` devolve linhas. */
export async function migrar({ exec, consultar }) {
  const pasta = path.join(process.cwd(), 'banco')
  await exec('create table if not exists migracoes (nome text primary key, aplicada_em timestamptz not null default now()); alter table migracoes enable row level security;')
  const feitas = new Set((await consultar('select nome from migracoes')).map((l) => l.nome))
  const novas = (await readdir(pasta)).filter((f) => f.endsWith('.sql') && !feitas.has(f)).sort()
  for (const nome of novas) {
    if (!/^[\w.-]+$/.test(nome)) throw new Error(`Nome de migração inválido: ${nome}`)
    const sql = await readFile(path.join(pasta, nome), 'utf8')
    await exec(`begin;\n${sql}\ninsert into migracoes (nome) values ('${nome}');\ncommit;`)
  }
  return novas
}
