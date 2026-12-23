'use server'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { sistema } from '@/lib/banco'
import { CADASTRO_FECHADO, cadastroAberto } from '@/lib/cadastro'
import { CONVITE_VALIDO } from '@/lib/convites'
import { bancoCheio, CONTA_NOVA } from '@/lib/conta-nova'
import { recusaDaSenha } from '@/lib/confirmar-senha'
import { responsavel, VERSAO_TEXTOS } from '@/lib/responsavel'
import { gravarSenha } from '@/lib/credencial'
import { conferirSenha, FilaCheia, gerarHash, hashToken, novoToken, problemaNaSenha } from '@/lib/senha'
import { abrirSessao, auditar, fecharSessao, usuarioAtual } from '@/lib/sessao'
import { dentroDoLimite, ipCliente, zerarLimite } from '@/lib/limites'
import { ganhaAcesso, pode } from '@/lib/permissoes'
import { id, texto, type Estado } from '@/lib/acao'
import { revalidatePath } from 'next/cache'

const email = z.string().trim().toLowerCase().pipe(z.email('Confira o e-mail.').max(200))
const senhaDigitada = z.string().min(1, 'Digite a senha.').max(200, 'Senha longa demais.')
const papel = z.enum(['admin', 'engenheiro', 'campo'], 'Escolha um perfil.')
const ESPERE = 'Muitas tentativas. Espere 15 minutos e tente de novo.'

const OCUPADO = 'Muita gente entrando agora. Tente de novo em alguns segundos.'
/** null = servidor ocupado; a ação responde OCUPADO. */
const seHouverVaga = <T,>(calculo: Promise<T>) =>
  calculo.catch((e) => { if (e instanceof FilaCheia) return null; throw e })

const ler = <S extends z.ZodType>(s: S, fd: FormData) => {
  const v = s.safeParse(Object.fromEntries(fd))
  return v.success ? { d: v.data as z.infer<S>, erro: null } : { d: null, erro: v.error.issues[0].message }
}

export async function entrar(_: Estado, fd: FormData): Promise<Estado> {
  const { d, erro } = ler(z.object({ email, senha: senhaDigitada }), fd)
  if (!d) return { erro }
  const ip = await ipCliente()
  const chave = `login:${d.email}:${ip}`
  // Três baldes: IP testando várias contas, mesma conta+IP, conta sob ataque distribuído. Para no primeiro cheio:
  // quem já está bloqueado não gasta as tentativas da conta (uma máquina só trancaria a dona) nem cria linha nova no banco.
  const livre = (ip === 'sem-ip' || (await dentroDoLimite(`login-ip:${ip}`, 60, 900)))
    && (await dentroDoLimite(chave, 8, 900)) && (await dentroDoLimite(`login-conta:${d.email}`, 40, 900))
  if (!livre) return { erro: ESPERE }

  const [u] = await sistema((q) => q('select id, empresa_id, senha_hash, ativo from usuarios where email = $1', [d.email]))
  const certa = await seHouverVaga(conferirSenha(d.senha, u?.senha_hash))
  if (certa === null) return { erro: OCUPADO }
  if (!certa || !u.ativo) {
    await sistema((q) => auditar(q, u ?? null, 'login_falhou'))
    return { erro: 'E-mail ou senha incorretos.' }
  }
  await zerarLimite(chave)
  await fecharSessao() // troca de sessão a cada login
  if (!(await abrirSessao(u.id, u.senha_hash))) return { erro: 'E-mail ou senha incorretos.' }
  await sistema((q) => auditar(q, { id: u.id, empresa_id: u.empresa_id }, 'login'))
  redirect('/app')
}

/** Fica no registro qual versão dos textos a pessoa aceitou. */
const aceite = () => (responsavel() ? `termos de ${VERSAO_TEXTOS}` : undefined)

export async function cadastrar(_: Estado, fd: FormData): Promise<Estado> {
  if (!cadastroAberto()) return { erro: CADASTRO_FECHADO }
  const { d, erro } = ler(z.object({ empresa: texto('o nome da empresa'), nome: texto('seu nome'), email, senha: senhaDigitada }), fd)
  if (!d) return { erro }
  const fraca = problemaNaSenha(d.senha, d.email)
  if (fraca) return { erro: fraca }
  const ip = await ipCliente()
  if (!(await dentroDoLimite(`cadastro:${ip}`, ip === 'sem-ip' ? 100 : 5, 3600))) return { erro: 'Muitos cadastros seguidos. Tente mais tarde.' }
  // Quem troca de IP a cada conta para aqui, e o banco nunca enche com conta nova.
  if (!(await dentroDoLimite('cadastro-dia', CONTA_NOVA.cadastrosPorDia, 86_400)) || (await sistema(bancoCheio))) {
    console.error('[cadastro] fechado pelo teto do dia ou pelo tamanho do banco')
    return { erro: 'O cadastro está cheio por hoje. Tente de novo amanhã.' }
  }

  const hash = await seHouverVaga(gerarHash(d.senha))
  if (!hash) return { erro: OCUPADO }
  const uid = await sistema(async (q) => {
    const [e] = await q('insert into empresas (nome, conta_nova) values ($1, exists (select 1 from empresas)) returning id', [d.empresa])
    const [u] = await q(
      `insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,$2,$3,$4,'admin')
       on conflict (email) do nothing returning id`, [e.id, d.nome, d.email, hash])
    if (!u) { await q('delete from empresas where id = $1', [e.id]); return null }
    await auditar(q, { id: u.id, empresa_id: e.id }, 'cadastro', aceite())
    return u.id as string
  })
  if (!uid) return { erro: 'Não deu para criar a conta com esse e-mail. Se ela já é sua, use Entrar.' }
  await fecharSessao()
  await abrirSessao(uid, hash)
  redirect('/app')
}

export async function sair() {
  await fecharSessao()
  redirect('/entrar')
}

export async function trocarSenha(_: Estado, fd: FormData): Promise<Estado> {
  const u = await usuarioAtual()
  if (!u) redirect('/entrar')
  const { d, erro } = ler(z.object({ atual: senhaDigitada, nova: senhaDigitada }), fd)
  if (!d) return { erro }
  if (!(await dentroDoLimite(`senha:${u.id}`, 8, 900))) return { erro: ESPERE }
  const [l] = await sistema((q) => q('select senha_hash from usuarios where id = $1', [u.id]))
  const certa = await seHouverVaga(conferirSenha(d.atual, l.senha_hash))
  if (certa === null) return { erro: OCUPADO }
  if (!certa) return { erro: 'A senha atual não confere.' }
  const fraca = problemaNaSenha(d.nova, u.email)
  if (fraca) return { erro: fraca }
  const hash = await seHouverVaga(gerarHash(d.nova))
  if (!hash) return { erro: OCUPADO }
  const trocou = await sistema(async (q) => {
    if (!(await gravarSenha(q, u.id, l.senha_hash, hash))) return false
    await auditar(q, u, 'senha_trocada')
    return true
  })
  if (!trocou) return { erro: 'A senha desta conta acabou de ser trocada em outro aparelho. Se não foi você, peça ao administrador um link de senha nova.' }
  await abrirSessao(u.id, hash)
  return { ok: 'Senha trocada. Os outros aparelhos foram desconectados.' }
}

// ---------- Equipe ----------
async function administrador() {
  const u = await usuarioAtual()
  if (!u) redirect('/entrar')
  return pode(u, 'equipe') ? u : null
}
const minhaSenha = z.string().max(200, 'Senha longa demais.').optional()
// Dar acesso ao dinheiro ou à equipe pede a senha: senão um celular desbloqueado criaria outra conta e levaria tudo por ela.
const NEGADO = { erro: 'Só administradores gerenciam a equipe.' }

export async function convidar(_: Estado, fd: FormData): Promise<Estado> {
  const u = await administrador()
  if (!u) return NEGADO
  const { d, erro } = ler(z.object({ email, papel, senha: minhaSenha }), fd)
  if (!d) return { erro }
  const recusa = ganhaAcesso({ papel: d.papel, ativo: true }) && (await recusaDaSenha(u, d.senha, `ao convidar ${d.papel}`))
  if (recusa) return { erro: recusa.erro }
  if (!(await dentroDoLimite(`convite:${u.empresa_id}`, 30, 3600))) return { erro: 'Muitos convites seguidos. Tente mais tarde.' }
  const token = novoToken()
  await sistema(async (q) => {
    await q('delete from convites where empresa_id = $1 and email = $2 and usuario_id is null', [u.empresa_id, d.email])
    await q(`insert into convites (token_hash, empresa_id, email, papel, criado_por, expira_em) values ($1,$2,$3,$4,$5, now() + interval '7 days')`,
      [hashToken(token), u.empresa_id, d.email, d.papel, u.id])
    await auditar(q, u, 'convite', `${d.email} como ${d.papel}`)
  })
  return { ok: `Convite para ${d.email} pronto. Copie o link e envie; ele vale 7 dias e só funciona uma vez.`, link: `/convite/${token}` }
}

export async function linkDeSenha(_: Estado, fd: FormData): Promise<Estado> {
  const u = await administrador()
  if (!u) return NEGADO
  const { d, erro } = ler(z.object({ usuario_id: id, senha: minhaSenha }), fd)
  if (!d) return { erro }
  if (d.usuario_id === u.id) return { erro: 'Para mudar a sua própria senha, use a página Conta.' }
  const [p] = await sistema((q) => q('select papel from usuarios where id = $1 and empresa_id = $2 and ativo', [d.usuario_id, u.empresa_id]))
  if (!p) return { erro: 'Pessoa não encontrada.' }
  // Vale até para campo: a conta tomada pelo link subiria junto numa promoção futura.
  const recusa = await recusaDaSenha(u, d.senha, 'ao gerar link de senha')
  if (recusa) return { erro: recusa.erro }
  const token = novoToken()
  const alvo = await sistema(async (q) => {
    const [a] = await q('select id, nome, email, papel from usuarios where id = $1 and empresa_id = $2 and ativo and papel = $3 for update', [d.usuario_id, u.empresa_id, p.papel]) // foi promovido no meio? recomeça e pede a senha
    if (!a) return null
    await q('delete from convites where usuario_id = $1', [a.id])
    await q(`insert into convites (token_hash, empresa_id, email, papel, usuario_id, criado_por, expira_em) values ($1,$2,$3,$4,$5,$6, now() + interval '1 day')`,
      [hashToken(token), u.empresa_id, a.email, a.papel, a.id, u.id])
    await auditar(q, u, 'link_de_senha', a.email)
    return a
  })
  if (!alvo) return { erro: 'Pessoa não encontrada.' }
  return { ok: `Link para ${alvo.nome} criar uma senha nova. Vale 24 horas.`, link: `/convite/${token}` }
}

export async function alterarMembro(_: Estado, fd: FormData): Promise<Estado> {
  const u = await administrador()
  if (!u) return NEGADO
  const { d, erro } = ler(z.object({ usuario_id: id, papel, ativo: z.enum(['sim', 'nao']), senha: minhaSenha }), fd)
  if (!d) return { erro }
  if (d.usuario_id === u.id) return { erro: 'Você não pode mudar o próprio acesso. Peça a outro administrador.' }
  const [p] = await sistema((q) => q('select papel, ativo from usuarios where id = $1 and empresa_id = $2', [d.usuario_id, u.empresa_id]))
  if (!p) return { erro: 'Pessoa não encontrada.' }
  const promove = ganhaAcesso({ papel: d.papel, ativo: d.ativo === 'sim' }, { papel: p.papel, ativo: p.ativo })
  const recusa = promove && (await recusaDaSenha(u, d.senha, `ao dar acesso de ${d.papel}`))
  if (recusa) return { erro: recusa.erro }
  if (d.papel === p.papel && (d.ativo === 'sim') === p.ativo) return { ok: 'Acesso atualizado.' } // nada muda, nada grava
  // Tirar acesso nunca espera; o resto tem limite, senão ligar e desligar sem parar encheria o registro.
  if ((promove || !p.ativo) && !(await dentroDoLimite(`acesso:${u.empresa_id}`, 60, 3600))) return { erro: 'Muitas mudanças seguidas. Tente mais tarde.' }
  const achou = await sistema(async (q) => {
    // Um de cada vez, conferindo de novo: dois administradores se rebaixando juntos deixariam a empresa sem nenhum.
    await q('select 1 from empresas where id = $1 for no key update', [u.empresa_id])
    const [eu] = await q(`select 1 from usuarios where id = $1 and empresa_id = $2 and papel = 'admin' and ativo`, [u.id, u.empresa_id])
    if (!eu) return null
    const [a] = await q('update usuarios set papel = $3, ativo = $4 where id = $1 and empresa_id = $2 and papel = $5 and ativo = $6 returning email',
      [d.usuario_id, u.empresa_id, d.papel, d.ativo === 'sim', p.papel, p.ativo])
    if (!a) return false
    // Link de senha pedido quando a pessoa tinha menos acesso não serve mais: foi gerado sem a senha de ninguém.
    if (promove) await q('delete from convites where usuario_id = $1', [d.usuario_id])
    if (d.ativo === 'nao' || d.papel !== 'admin') await q('delete from convites where criado_por = $1', [d.usuario_id])
    if (d.ativo === 'nao') {
      await q('delete from sessoes where usuario_id = $1', [d.usuario_id])
      await q('delete from inscricoes_push where usuario_id = $1', [d.usuario_id])
      await q('delete from convites where usuario_id = $1', [d.usuario_id])
    }
    await auditar(q, u, 'acesso_alterado', `${a.email}: ${d.papel}, ativo: ${d.ativo}`)
    return true
  })
  revalidatePath('/app/equipe')
  if (achou === null) return NEGADO
  return achou ? { ok: 'Acesso atualizado.' } : { erro: 'O acesso desta pessoa mudou agora há pouco. Atualize a página e tente de novo.' }
}

export async function cancelarConvite(_: Estado, fd: FormData): Promise<Estado> {
  const u = await administrador()
  if (!u) return NEGADO
  const { d, erro } = ler(z.object({ email }), fd)
  if (!d) return { erro }
  await sistema(async (q) => {
    const fora = await q('delete from convites where empresa_id = $1 and email = $2 and usuario_id is null returning 1', [u.empresa_id, d.email])
    if (fora.length) await auditar(q, u, 'convite_cancelado', d.email) // repetir não enche o registro
  })
  revalidatePath('/app/equipe')
  return { ok: 'Convite cancelado.' }
}

export async function aceitarConvite(_: Estado, fd: FormData): Promise<Estado> {
  const { d, erro } = ler(z.object({ token: z.string().length(43), nome: z.string().trim().max(120).default(''), senha: senhaDigitada }), fd)
  if (!d) return { erro }
  const ip = await ipCliente()
  if (ip !== 'sem-ip' && !(await dentroDoLimite(`aceite:${ip}`, 20, 900))) return { erro: ESPERE }
  const INVALIDO = 'Este link venceu ou já foi usado. Peça um novo ao administrador.'
  const [c] = await sistema((q) => q(`select c.email, c.usuario_id from convites c where ${CONVITE_VALIDO}`, [hashToken(d.token)]))
  if (!c) return { erro: INVALIDO }
  if (!c.usuario_id && !d.nome) return { erro: 'Preencha seu nome.' }
  const fraca = problemaNaSenha(d.senha, c.email)
  if (fraca) return { erro: fraca }
  const hash = await seHouverVaga(gerarHash(d.senha))
  if (!hash) return { erro: OCUPADO }

  const r = await sistema(async (q): Promise<{ uid: string } | { erro: string }> => {
    // Marca como usado de forma atômica: dois cliques ao mesmo tempo não aceitam duas vezes.
    const [k] = await q(`update convites c set usado_em = now() where ${CONVITE_VALIDO}
                         returning empresa_id, email, papel, usuario_id`, [hashToken(d.token)])
    if (!k) return { erro: INVALIDO }
    if (k.usuario_id) {
      await q('update usuarios set senha_hash = $2 where id = $1 and empresa_id = $3', [k.usuario_id, hash, k.empresa_id])
      await q('delete from sessoes where usuario_id = $1', [k.usuario_id])
      await q('delete from inscricoes_push where usuario_id = $1', [k.usuario_id]) // aparelho perdido para de receber avisos
      await auditar(q, { id: k.usuario_id, empresa_id: k.empresa_id }, 'senha_redefinida')
      return { uid: k.usuario_id }
    }
    const [n] = await q(`insert into usuarios (empresa_id, nome, email, senha_hash, papel) values ($1,$2,$3,$4,$5)
                         on conflict (email) do nothing returning id`, [k.empresa_id, d.nome, k.email, hash, k.papel])
    if (!n) return { erro: 'Esse e-mail já tem conta. Peça o convite para outro e-mail.' }
    await auditar(q, { id: n.id, empresa_id: k.empresa_id }, 'convite_aceito', aceite())
    return { uid: n.id }
  })
  if ('erro' in r) return r
  await fecharSessao()
  redirect((await abrirSessao(r.uid, hash)) ? '/app' : '/entrar')
}

/** Aparência deste aparelho. Não é segredo nem dado da empresa: fica só no cookie. */
export async function mudarTema(fd: FormData) {
  const escuro = fd.get('tema') === 'escuro'
  ;(await cookies()).set('tema', escuro ? 'escuro' : 'claro', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 31_536_000 })
  revalidatePath('/', 'layout')
}
