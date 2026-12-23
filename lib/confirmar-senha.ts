import { sistema } from '@/lib/banco'
import { dentroDoLimite } from '@/lib/limites'
import type { Usuario } from '@/lib/permissoes'
import { conferirSenha, FilaCheia } from '@/lib/senha'
import { auditar } from '@/lib/sessao'

/**
 * Pede a senha de novo antes do que um celular desbloqueado não pode fazer sozinho. Devolve o motivo da recusa, ou null se conferiu.
 * Todas as telas somam na mesma contagem, para ninguém tentar em dobro; quem foi bloqueado ou rebaixado no caminho não passa.
 */
export async function recusaDaSenha(u: Usuario, senha: string | undefined, onde: string): Promise<{ erro: string; status: number } | null> {
  if (!senha || senha.length > 200) return { erro: 'Digite sua senha.', status: 400 }
  if (!(await dentroDoLimite(`senha:${u.id}`, 8, 900))) return { erro: 'Muitas tentativas. Espere 15 minutos e tente de novo.', status: 429 }
  const [l] = await sistema((q) => q('select senha_hash from usuarios where id = $1 and empresa_id = $2 and ativo and papel = $3', [u.id, u.empresa_id, u.papel]))
  try {
    if (await conferirSenha(senha, l?.senha_hash)) {
      await sistema((q) => q('update limites set contagem = greatest(contagem - 1, 0) where chave = $1', [`senha:${u.id}`])) // acerto não gasta tentativa; os erros continuam somados
      return null
    }
  } catch (e) {
    if (e instanceof FilaCheia) return { erro: 'Muita gente entrando agora. Tente de novo em alguns segundos.', status: 503 }
    throw e
  }
  await sistema((q) => auditar(q, u, 'login_falhou', onde))
  return { erro: 'A senha não confere.', status: 403 }
}
