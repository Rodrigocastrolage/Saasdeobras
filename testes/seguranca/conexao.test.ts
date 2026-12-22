import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import tls from 'node:tls'
import pg from 'pg'
import { expect, it } from 'vitest'
import { conexao } from '@/banco/conexao.mjs'

/** Banco falso: responde ao pedido de criptografia com 'S' ou 'N' e guarda tudo que o cliente mandar depois. */
async function falso(resposta: 'S' | 'N', certificado?: { key: Buffer; cert: Buffer }) {
  let recebido = ''
  const s = net.createServer((c) => {
    c.on('error', () => {})
    c.once('data', () => {
      c.write(resposta)
      if (!certificado) return c.on('data', (d) => { recebido += d })
      const seguro = new tls.TLSSocket(c, { isServer: true, ...certificado })
      seguro.on('error', () => {}).on('data', (d) => { recebido += d })
    })
  })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  // Mesmas opções que o app usa para um endereço de fora, apontadas para o servidor falso.
  const { ssl } = conexao('postgres://ana:segredo@db.exemplo.com/x?sslmode=no-verify')
  const cliente = new pg.Client({ host: '127.0.0.1', port: (s.address() as net.AddressInfo).port, user: 'ana', password: 'segredo', ssl, connectionTimeoutMillis: 5000 })
  const erro = await cliente.connect().then(() => null, (e: Error) => e)
  s.close()
  return { erro, recebido }
}

it('banco de fora: criptografia com certificado conferido, e o endereço não consegue desligar', () => {
  for (const fim of ['', '?sslmode=disable', '?sslmode=require&uselibpqcompat=true', '?sslmode=no-verify', '?ssl=false', '?ssl=0', '?SSLMODE=disable']) {
    const c = conexao(`postgres://a:b%23c@db.exemplo.com:6543/x${fim}`)
    // O pg junta o que vem do endereço por cima das opções: confere o resultado final.
    const real = new pg.Client(c) as unknown as { ssl: unknown; password: string; port: number }
    expect(real.ssl, fim).toMatchObject({ rejectUnauthorized: true })
    expect([real.password, real.port]).toEqual(['b#c', 6543])
  }
  // Endereços em que o host lido por um leitor de URL não é o que o pg usa, e IP escrito como número.
  for (const e of ['postgres://a:b@localhost/x?host=db.exemplo.com', 'postgres://a:b@localhost/x?host=localhost&host=db.exemplo.com',
    'postgres://a:%zz@db.exemplo.com/x?h%6Fst=localhost', 'postgres://a:b@134744072/x', 'postgres://a:b@0x08080808/x']) {
    const real = new pg.Client(conexao(e)) as unknown as { ssl: unknown }
    expect(real.ssl, e).toMatchObject({ rejectUnauthorized: true })
  }
  for (const h of ['localhost', '127.0.0.1', '[::1]', 'banco']) expect(conexao(`postgres://a:b@${h}/x`).ssl, h).toBe(false)
})

it('servidor sem criptografia é recusado sem receber a senha', async () => {
  const { erro, recebido } = await falso('N')
  expect(erro?.message).toMatch(/does not support SSL/)
  expect(recebido).toBe('')
})

it('servidor impostor, com certificado próprio, é recusado sem receber nada', async () => {
  const d = mkdtempSync(path.join(tmpdir(), 'cert-'))
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=db.exemplo.com', '-keyout', `${d}/k`, '-out', `${d}/c`], { stdio: 'ignore' })
    const { erro, recebido } = await falso('S', { key: readFileSync(`${d}/k`), cert: readFileSync(`${d}/c`) })
    expect(erro?.message).toMatch(/self.signed/)
    expect(recebido).toBe('')
  } finally { rmSync(d, { recursive: true }) }
})

it('endereço mal escrito não joga a senha no registro de erros', () => {
  for (const e of ['postgres://ana:segredo#1@db.exemplo.com:porta/x', 'postgres://ana:123/segredo@db.exemplo.com/x', 'postgres://ana:123#segredo@db.exemplo.com/x', 'postgres://ana:segredo%E0@db.exemplo.com/x',
    'postgres://ana:123?segredo@db.exemplo.com/x', 'postgres://ana:123/seg?segredo@db.exemplo.com/x', 'postgres://ana:123/segredo%40db.exemplo.com/x', 'socket:db.exemplo.com?host=localhost']) {
    let erro: unknown
    try { conexao(e) } catch (x) { erro = x }
    expect(erro, e).toBeInstanceOf(Error)
    expect(JSON.stringify(erro, Object.getOwnPropertyNames(erro))).not.toContain('segredo')
  }
})
