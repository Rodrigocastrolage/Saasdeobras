import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto'

const N = 2 ** 15, R = 8, P = 3, TAM = 32 // parâmetros recomendados pela OWASP (~32 MB por cálculo)

// O cálculo é caro de propósito. A fila impede que uma enxurrada de logins tome toda a CPU e a memória do servidor.
// Um teto global de tentativas seria pior: qualquer um trancaria o login de todos.
const SIMULTANEOS = 2, FILA = 40
let ativos = 0
const espera: (() => void)[] = []
export class FilaCheia extends Error {}

async function derivar(senha: string, sal: Buffer, n = N, r = R, p = P) {
  if (ativos >= SIMULTANEOS && espera.length >= FILA) throw new FilaCheia()
  if (ativos >= SIMULTANEOS) await new Promise<void>((vez) => espera.push(vez))
  else ativos++
  try {
    return await new Promise<Buffer>((ok, falha) =>
      scrypt(senha.normalize('NFKC'), sal, TAM, { N: n, r, p, maxmem: 256 * n * r }, (e, k) => (e ? falha(e) : ok(k))))
  } finally {
    const proximo = espera.shift()
    if (proximo) proximo() // passa a vaga adiante
    else ativos--
  }
}

export async function gerarHash(senha: string) {
  const sal = randomBytes(16)
  return ['scrypt', N, R, P, sal.toString('base64'), (await derivar(senha, sal)).toString('base64')].join('$')
}

// Hash de uma senha aleatória: conta inexistente gasta o mesmo tempo que senha errada.
const FALSO = `scrypt$${N}$${R}$${P}$${randomBytes(16).toString('base64')}$${randomBytes(TAM).toString('base64')}`

export async function conferirSenha(senha: string, hash: string | undefined) {
  const [, n, r, p, sal, chave] = (hash ?? FALSO).split('$')
  const esperado = Buffer.from(chave, 'base64')
  const obtido = await derivar(senha, Buffer.from(sal, 'base64'), +n, +r, +p)
  return esperado.length === obtido.length && timingSafeEqual(esperado, obtido) && hash !== undefined
}

const FRACAS = ['12345678', 'password', 'senha123', 'qwerty', 'obra1234', 'brasil', 'mudar123', 'admin123', 'abcdefgh']

/** Devolve o motivo da recusa, ou null se a senha serve. Tamanho vale mais que símbolo (NIST 800-63B). */
export function problemaNaSenha(senha: string, email = '') {
  if (senha.length < 10) return 'Use uma senha com pelo menos 10 caracteres.'
  if (senha.length > 200) return 'Senha longa demais.'
  const s = senha.toLowerCase()
  const usuario = email.split('@')[0]
  if (new Set(s).size < 5 || FRACAS.some((f) => s.startsWith(f)) || (usuario.length > 3 && s.includes(usuario)))
    return 'Essa senha é fácil de adivinhar. Tente uma frase curta que só você conhece.'
  return null
}

export const novoToken = () => randomBytes(32).toString('base64url')
export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex')
