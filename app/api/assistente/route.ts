import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { comEmpresa, sistema } from '@/lib/banco'
import { buscarConversa, criarConversa, marcarFinanceira } from '@/lib/conversas'
import { lerCorpo } from '@/lib/corpo'
import { data, hoje } from '@/lib/formato'
import { ferramentas, iaLigada, INSTRUCOES, LIMITE_DIARIO, MODELO } from '@/lib/ia'
import { dentroDoLimite } from '@/lib/limites'
import { buscarObra } from '@/lib/obra'
import { mesmaOrigem } from '@/lib/origem'
import { PAPEIS } from '@/lib/permissoes'
import { usuarioAtual } from '@/lib/sessao'

export const maxDuration = 120

const Corpo = z.object({
  pergunta: z.string().trim().min(1).max(3000),
  conversa_id: z.uuid().nullish(),
  obra_id: z.uuid().nullish(),
})
const erro = (mensagem: string, status: number) => Response.json({ erro: mensagem }, { status })

export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return erro('Origem não permitida.', 403)
  const u = await usuarioAtual()
  if (!u) return erro('Entre de novo para continuar.', 401)
  if (!iaLigada()) return erro('O assistente ainda não foi ligado: falta configurar a chave da IA no servidor.', 503)
  const bruto = await lerCorpo(req, 32_000)
  let json: unknown = null
  try { json = bruto && JSON.parse(bruto.toString('utf8')) } catch { /* cai na validação */ }
  const corpo = Corpo.safeParse(json)
  if (!corpo.success) return erro('Escreva uma pergunta de até 3.000 letras.', 400)
  if (!(await dentroDoLimite(`ia:${u.id}`, 10, 60))) return erro('Muitas perguntas seguidas. Espere um minuto.', 429)
  const { pergunta, obra_id } = corpo.data

  // Reserva a pergunta antes de chamar a API, para que chamadas em paralelo não furem o limite.
  const dia = hoje()
  const [uso] = await sistema((q) => q<{ perguntas: number }>(
    `insert into uso_ia as x (empresa_id, dia, perguntas) values ($1, $2, 1)
     on conflict (empresa_id, dia) do update set perguntas = x.perguntas + 1 returning perguntas`, [u.empresa_id, dia]))
  if (uso.perguntas > LIMITE_DIARIO) return erro(`Sua empresa usou as ${LIMITE_DIARIO} perguntas de hoje. Amanhã libera de novo.`, 429)

  const preparo = await comEmpresa(u, async (q) => {
    const obra = obra_id ? await buscarObra(q, obra_id) : null
    let conversa = corpo.data.conversa_id
    if (conversa) {
      if (!(await buscarConversa(q, u, conversa))) return null
      await marcarFinanceira(q, u, conversa)
    } else {
      conversa = await criarConversa(q, u, obra?.id ?? null, pergunta.slice(0, 80))
    }
    const anteriores = await q<{ papel: 'user' | 'assistant'; conteudo: string }>(
      'select papel, conteudo from (select * from mensagens where conversa_id = $1 order by id desc limit 20) x order by id', [conversa])
    await q(`insert into mensagens (conversa_id, papel, conteudo) values ($1, 'user', $2)`, [conversa, pergunta])
    return { obra, conversa, anteriores }
  })
  if (!preparo) return erro('Conversa não encontrada.', 404)
  const { obra, conversa, anteriores } = preparo
  while (anteriores[0]?.papel === 'assistant') anteriores.shift() // a API exige começar pelo usuário

  const contexto = `Hoje é ${data(dia)}. Você fala com ${u.nome}, perfil ${PAPEIS[u.papel].nome}.` +
    (obra ? ` A pessoa está com esta obra aberta: ${JSON.stringify({ id: obra.id, nome: obra.nome })}.` : ' Nenhuma obra aberta; se a pergunta for sobre uma obra, consulte listar_obras.')

  const runner = new Anthropic({ timeout: 90_000 }).beta.messages.toolRunner({
    model: MODELO,
    max_tokens: 16_000,
    max_iterations: 8,
    stream: true,
    // Sem thread: a conversa fica só no nosso banco e o modelo reserva (fallbacks) sempre é tentado.
    thread: false,
    output_config: { effort: 'medium' },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: [{ type: 'text', text: INSTRUCOES, cache_control: { type: 'ephemeral' } }, { type: 'text', text: contexto }],
    tools: ferramentas(u),
    messages: [...anteriores.map((m) => ({ role: m.papel, content: m.conteudo })), { role: 'user' as const, content: pergunta }],
  }, { signal: req.signal })

  const cod = new TextEncoder()
  const saida = new ReadableStream({
    async start(c) {
      const enviar = (o: object) => { try { c.enqueue(cod.encode(JSON.stringify(o) + '\n')) } catch { /* a pessoa fechou a página */ } }
      let texto = '', entrada = 0, saidaTokens = 0
      enviar({ t: 'inicio', conversa_id: conversa })
      try {
        for await (const parte of runner) {
          if (texto && !texto.endsWith('\n')) { texto += '\n\n'; enviar({ t: 'texto', v: '\n\n' }) }
          for await (const ev of parte) {
            if (ev.type === 'content_block_start' && ev.content_block.type === 'tool_use') enviar({ t: 'consulta', v: ev.content_block.name })
            if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') { texto += ev.delta.text; enviar({ t: 'texto', v: ev.delta.text }) }
          }
          const m = await parte.finalMessage()
          entrada += m.usage.input_tokens + (m.usage.cache_read_input_tokens ?? 0) + (m.usage.cache_creation_input_tokens ?? 0)
          saidaTokens += m.usage.output_tokens
          if (m.stop_reason === 'refusal') enviar({ t: 'erro', v: 'O assistente não pode responder a essa pergunta. Tente perguntar de outro jeito.' })
          if (m.stop_reason === 'max_tokens') enviar({ t: 'erro', v: 'A resposta ficou longa e foi cortada. Peça para continuar.' })
        }
        if (!texto.trim()) enviar({ t: 'erro', v: 'A resposta veio vazia. Tente perguntar de outro jeito.' })
      } catch (e) {
        if (!req.signal.aborted) {
          console.error('[assistente]', e instanceof Anthropic.APIError ? `${e.status} ${e.requestID} ${e.message}` : e)
          enviar({ t: 'erro', v:
            e instanceof Anthropic.AuthenticationError ? 'A chave da IA configurada no servidor foi recusada.'
            : e instanceof Anthropic.RateLimitError ? 'O serviço de IA está cheio agora. Tente em um minuto.'
            : 'O assistente falhou no meio da resposta. Tente de novo.' })
        }
      }
      await Promise.all([
        texto.trim() && comEmpresa(u, (q) => q(`insert into mensagens (conversa_id, papel, conteudo) values ($1, 'assistant', $2)`, [conversa, texto.trim()])),
        sistema((q) => q('update uso_ia set tokens_entrada = tokens_entrada + $3, tokens_saida = tokens_saida + $4 where empresa_id = $1 and dia = $2', [u.empresa_id, dia, entrada, saidaTokens])),
      ]).catch((e) => console.error('[assistente] ao salvar', e))
      try { c.close() } catch { /* já fechado */ }
    },
  })
  return new Response(saida, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' } })
}
