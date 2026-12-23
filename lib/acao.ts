import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { comEmpresa, type Consulta } from '@/lib/banco'
import { contaNovaSemEspaco, freioContaNova, SEM_ESPACO } from '@/lib/conta-nova'
import { pode, type Permissao, type Usuario } from '@/lib/permissoes'
import { usuarioAtual } from '@/lib/sessao'
import { lerNumero, somarDias } from '@/lib/formato'

export type Estado = { erro?: string; ok?: string; alerta?: string; link?: string } | null
export class ErroUsuario extends Error {}
/** Erro para o registro da hospedagem. A mensagem e o detalhe do Postgres repetem o que a pessoa digitou: só vai onde quebrou. */
export const semDados = (e: unknown) => {
  const { name, code, table, constraint, stack, message } = (e ?? {}) as Error & { code?: string; table?: string; constraint?: string }
  return JSON.stringify({ name, code, table, constraint, onde: stack?.replace(message, () => '').split('\n').filter((l) => /^\s+at /.test(l)).slice(0, 6).map((l) => l.trim()) })
}

/**
 * Porta única das ações de negócio: sessão → permissão → validação → transação restrita à empresa.
 * Toda Server Action é um endpoint público; nenhuma pode pular estes passos.
 */
export async function executar<S extends z.ZodType>(
  permissao: Permissao, esquema: S, fd: FormData,
  fn: (q: Consulta, d: z.infer<S>, u: Usuario) => Promise<{ ok?: string; alerta?: string; ir?: string } | void>,
  // apaga: passa mesmo com o espaço da conta nova esgotado, é como ela abre lugar. pesoKB: ação de formulário pequeno que grava muito.
  { apaga = false, pesoKB = 0 } = {},
): Promise<Estado> {
  const u = await usuarioAtual()
  if (!u) redirect('/entrar')
  if (!pode(u, permissao)) return { erro: 'Seu perfil não tem permissão para isso.' }
  const v = esquema.safeParse(Object.fromEntries(fd))
  if (!v.success) return { erro: v.error.issues[0].message }
  if (!apaga) {
    let bytes = (pesoKB * 1024) / 3 // o freio triplica
    for (const [campo, x] of fd) bytes += 64 + campo.length + (typeof x === 'string' ? Buffer.byteLength(x) : x.size) // um campo pode virar uma linha
    const freio = await freioContaNova(u.empresa_id, 'dados', bytes)
    if (freio) return { erro: freio }
  }
  let r
  try {
    r = await comEmpresa(u, async (q) => {
      if (!apaga && (await contaNovaSemEspaco(q))) throw new ErroUsuario(SEM_ESPACO)
      return fn(q, v.data, u)
    })
  } catch (e) {
    if (e instanceof ErroUsuario) return { erro: e.message }
    const codigo = (e as { code?: string }).code
    if (codigo === '23503') return { erro: 'Registro não encontrado. Atualize a página.' }
    if (codigo === '23505') return { erro: 'Já existe um registro igual a esse.' }
    console.error('[acao]', semDados(e))
    return { erro: 'Não deu para salvar. Tente de novo em instantes.' }
  }
  revalidatePath('/app', 'layout')
  if (r?.ir) redirect(r.ir)
  return { ok: r?.ok ?? 'Salvo.', alerta: r?.alerta }
}

// ---- Campos de formulário
export const id = z.uuid('Registro inválido.')
/** O Postgres não guarda o caractere nulo: recusar aqui evita erro 500. */
const semNulo = (s: string) => !s.includes('\0')
export const texto = (nome: string, max = 120) =>
  z.string({ error: `Preencha ${nome}.` }).trim().min(1, `Preencha ${nome}.`).max(max, `Encurte ${nome} (máximo ${max} letras).`).refine(semNulo, `Confira ${nome}: tem um caractere inválido.`)
export const textoOpcional = (max = 120) => z.string().trim().max(max, `Texto longo demais (máximo ${max} letras).`).refine(semNulo, 'O texto tem um caractere inválido.').default('')
export const numeroBR = (nome: string, { min = 0, max = 1e9, positivo = false } = {}) =>
  z.string({ error: `Preencha ${nome}.` }).transform(lerNumero)
    .refine((n) => Number.isFinite(n), `Confira ${nome}: use só números, como 1.250,50.`)
    .refine((n) => n <= max && (positivo ? n > 0 : n >= min), `Confira ${nome}: valor fora do esperado.`)
export const centavos = (nome: string, positivo = false) => numeroBR(nome, { positivo }).transform((n) => Math.round(n * 100)).refine((n) => !positivo || n > 0, `Confira ${nome}: precisa ser pelo menos R$ 0,01.`)
export const dataISO = z.iso.date('Confira a data.').refine((d) => d >= '2000-01-01' && d <= '2100-12-31', 'Confira a data.')
/** Fatos (compra, diário, gasto) não acontecem no futuro. A folga de 1 dia cobre fuso. */
export const dataPassada = dataISO.refine((d) => d <= somarDias(new Date().toISOString().slice(0, 10), 1), 'Essa data ainda não chegou.')
export const dataOpcional = z.union([z.literal(''), dataISO]).default('').transform((v) => v || null)
export const marcado = z.literal('on').optional().transform((v) => v === 'on')
