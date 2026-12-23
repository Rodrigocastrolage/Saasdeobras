import { createECDH } from 'node:crypto'
import { sendNotification } from 'web-push'
import type { Usuario } from '@/lib/permissoes'
import { pode } from '@/lib/permissoes'
import { avisosDaObra, contasAbertas } from '@/lib/avisos'
import { alugueisAbertos } from '@/lib/aluguel'
import { comEmpresa, sistema } from '@/lib/banco'
import { hoje } from '@/lib/formato'
import { analisarObra, listarObras } from '@/lib/obra'

/** Só os serviços dos navegadores. Sem isto, um endereço inventado faria o servidor chamar a rede interna. */
export function enderecoDePush(s: string) {
  try {
    const u = new URL(s)
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && s.length <= 1000 &&
      /^(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(u.hostname)
  } catch { return false }
}

/** A chave pública sai da privada: um segredo só para configurar. Sem ele, os avisos ficam desligados. */
function chaves() {
  const privada = process.env.VAPID_PRIVATE_KEY?.trim()
  if (!privada) return null
  try {
    const e = createECDH('prime256v1')
    e.setPrivateKey(Buffer.from(privada, 'base64url'))
    return { privada, publica: e.getPublicKey().toString('base64url') }
  } catch { console.error('[avisos] VAPID_PRIVATE_KEY inválida'); return null }
}
export const chavePublica = () => chaves()?.publica ?? null

export type Inscricao = { id: string; endereco: string; p256dh: string; auth: string }
export type Mensagem = { titulo: string; texto: string; url: string; grupo: string }

/** Devolve se pelo menos um aparelho recebeu. Aparelho que não existe mais sai da lista. */
export async function enviarPush(inscricoes: Inscricao[], m: Mensagem) {
  const k = chaves()
  if (!k) return false
  const r = await Promise.all(inscricoes.filter((i) => enderecoDePush(i.endereco)).map(async (i) => {
    try {
      await sendNotification({ endpoint: i.endereco, keys: { p256dh: i.p256dh, auth: i.auth } }, JSON.stringify(m),
        { vapidDetails: { subject: process.env.APP_URL?.startsWith('https://') ? new URL(process.env.APP_URL).origin : 'https://example.com', publicKey: k.publica, privateKey: k.privada }, TTL: 86_400, timeout: 8000 })
      return true
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) await sistema((q) => q('delete from inscricoes_push where id = $1', [i.id]))
      console.error('[avisos] envio falhou', status ?? (e as { code?: string }).code ?? (e as Error).name) // o endereço é secreto: não vai para o registro
      return false
    }
  }))
  return r.includes(true)
}

const REPETE_DIAS = 7
/** Avisos novos de uma pessoa, uma notificação por obra. Só títulos: aparece na tela bloqueada, sem valores. */
export async function avisarPessoa(u: Usuario, enviar = enviarPush, fim = Infinity) {
  const inscricoes = await comEmpresa(u, (q) => q<Inscricao>('select id, endereco, p256dh, auth from inscricoes_push limit 10'))
  if (!inscricoes.length) return 0
  const obras = (await comEmpresa(u, listarObras)).filter((o) => o.situacao !== 'concluida').slice(0, 30)
  let enviados = 0
  for (const obra of obras) {
    if (Date.now() > fim) break
    const valores = pode(u, 'financeiro')
    const novos = await comEmpresa(u, async (q) => {
      const { analise, etapas, aportes_centavos } = await analisarObra(q, obra)
      const avisos = avisosDaObra({ obra, analise, etapas, aportes_centavos, contas: valores ? await contasAbertas(q, obra.id) : [], alugueis: await alugueisAbertos(q, obra.id, valores) }, valores, hoje())
      const ja = new Set((await q(`select chave from avisos_enviados where obra_id = $1 and enviado_em > now() - make_interval(days => ${REPETE_DIAS})`, [obra.id])).map((l) => l.chave))
      return avisos.filter((a) => !ja.has(a.chave))
    })
    if (!novos.length) continue
    const linhas = novos.slice(0, 4).map((a) => a.titulo.slice(0, 120))
    if (novos.length > 4) linhas.push(`E mais ${novos.length - 4}`)
    if (!await enviar(inscricoes, { titulo: obra.nome.slice(0, 80), texto: linhas.join('\n'), url: `/app/obras/${obra.id}`, grupo: obra.id })) continue
    enviados++
    await comEmpresa(u, async (q) => {
      await q(`delete from avisos_enviados where obra_id = $1 and enviado_em < now() - interval '60 days'`, [obra.id])
      await q('insert into avisos_enviados (obra_id, chave) select $1, unnest($2::text[]) on conflict (usuario_id, obra_id, chave) do update set enviado_em = now()', [obra.id, [...new Set(novos.map((a) => a.chave))]])
    })
  }
  return enviados
}

/** Rodada diária: cada pessoa com aparelho inscrito, da que espera há mais tempo, até acabar o prazo. */
export async function rodadaDeAvisos(prazoMs: number, enviar = enviarPush) {
  const fim = Date.now() + prazoMs
  let pessoas = 0, enviados = 0
  while (Date.now() < fim) {
    // Marca antes de enviar: duas rodadas ao mesmo tempo não avisam a mesma pessoa.
    const [u] = await sistema((q) => q<Usuario>(
      `update usuarios u set avisos_em = now() from empresas e
        where e.id = u.empresa_id and u.id = (
          select p.id from usuarios p where p.ativo and (p.avisos_em is null or p.avisos_em < now() - interval '12 hours')
             and exists (select 1 from inscricoes_push i where i.usuario_id = p.id)
           order by p.avisos_em nulls first, p.id limit 1 for update skip locked)
        returning u.id, u.empresa_id, e.nome as empresa, u.nome, u.email, u.papel`))
    if (!u) return { pessoas, enviados, completa: true }
    pessoas++
    try { enviados += await avisarPessoa(u, enviar, fim) } catch (e) { console.error('[avisos]', (e as Error).message) }
  }
  return { pessoas, enviados, completa: false }
}
