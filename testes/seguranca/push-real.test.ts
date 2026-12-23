import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto'
import { EventEmitter } from 'node:events'
import https from 'node:https'
import { afterAll, expect, it, vi } from 'vitest'
import { enviarPush } from '@/lib/push'

// Biblioteca de verdade, só a rede é falsa: simular a biblioteca escondeu que o envio quebrava em produção.
const pedidos: { op: Record<string, any>; corpo: Buffer }[] = []
vi.spyOn(https, 'request').mockImplementation(((op: Record<string, any>, resposta: (r: unknown) => void) => {
  const p = { op, corpo: Buffer.alloc(0) as Buffer }
  pedidos.push(p)
  return Object.assign(new EventEmitter(), { write: (c: Buffer) => { p.corpo = c }, end: () => { const r = Object.assign(new EventEmitter(), { statusCode: 201, headers: {} }); resposta(r); r.emit('end') } })
}) as never)
afterAll(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

it('monta, cifra e assina o aviso de um jeito que o aparelho consegue abrir', async () => {
  const servidor = createECDH('prime256v1'), aparelho = createECDH('prime256v1'), auth = randomBytes(16)
  servidor.generateKeys(); aparelho.generateKeys()
  vi.stubEnv('VAPID_PRIVATE_KEY', servidor.getPrivateKey('base64url')); vi.stubEnv('APP_URL', 'https://app.com')
  const m = { titulo: 'Avisos ligados', texto: 'Olá', url: '/app', grupo: 'teste' }
  expect(await enviarPush([{ id: '', endereco: 'https://web.push.apple.com/abc', p256dh: aparelho.getPublicKey('base64url'), auth: auth.toString('base64url') }], m)).toBe(true)
  const [{ op, corpo }] = pedidos
  expect([op.hostname, op.path, op.method]).toEqual(['web.push.apple.com', '/abc', 'POST'])

  // Assinatura VAPID (RFC 8292)
  const [, jwt, k] = /^vapid t=([\w.-]+), k=([\w-]+)$/.exec(op.headers.Authorization)!
  expect(k).toBe(servidor.getPublicKey('base64url'))
  const [cab, dados, sinal] = jwt.split('.'), pub = servidor.getPublicKey()
  const chave = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } })
  expect(verify('sha256', Buffer.from(`${cab}.${dados}`), { key: chave, dsaEncoding: 'ieee-p1363' }, Buffer.from(sinal, 'base64url'))).toBe(true)
  expect(JSON.parse(Buffer.from(dados, 'base64url').toString())).toMatchObject({ aud: 'https://web.push.apple.com', sub: 'https://app.com' })

  // Conteúdo (RFC 8291): sal(16) tamanho(4) n(1) chave(65) texto cifrado
  const sal = corpo.subarray(0, 16), deles = corpo.subarray(21, 86), cifrado = corpo.subarray(86)
  const h = (ikm: Buffer, s: Buffer, info: Buffer | string, n: number) => Buffer.from(hkdfSync('sha256', ikm, s, info, n))
  const ikm = h(aparelho.computeSecret(deles), auth, Buffer.concat([Buffer.from('WebPush: info\0'), aparelho.getPublicKey(), deles]), 32)
  const d = createDecipheriv('aes-128-gcm', h(ikm, sal, 'Content-Encoding: aes128gcm\0', 16), h(ikm, sal, 'Content-Encoding: nonce\0', 12))
  d.setAuthTag(cifrado.subarray(-16))
  const aberto = Buffer.concat([d.update(cifrado.subarray(0, -16)), d.final()])
  expect(JSON.parse(aberto.subarray(0, aberto.lastIndexOf(2)).toString())).toEqual(m)
})
