import OpenAI from 'openai'
import { z } from 'zod'
import { semDados } from '@/lib/acao'
import { comEmpresa } from '@/lib/banco'
import { buscarConversa, criarConversa, marcarFinanceira } from '@/lib/conversas'
import { lerCorpo } from '@/lib/corpo'
import { data } from '@/lib/formato'
import { codigoAnonimo, erroParaLog, explicarErroIA, ferramentas, iaLigada, INSTRUCOES, LIMITE_DIARIO, MODELO } from '@/lib/ia'
import { dentroDoLimite } from '@/lib/limites'
import { buscarObra } from '@/lib/obra'
import { mesmaOrigem } from '@/lib/origem'
import { PAPEIS } from '@/lib/permissoes'
import { usuarioAtual } from '@/lib/sessao'
import { reservarUso, somarTokens } from '@/lib/uso'

export const maxDuration = 120
/** Idas e vindas por pergunta; na última ele responde com o que já consultou. */
const MAX_PASSOS = 8
// Teto de custo: uma pergunta conta como uma no limite diário, então não pode virar dezenas de consultas grandes.
const MAX_CONSULTAS = 8, MAX_LETRAS = 40_000, MAX_ENTRADA = 150_000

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

  const dia = await reservarUso(u.empresa_id)
  if (!dia) return erro(`Sua empresa usou as ${LIMITE_DIARIO} perguntas de hoje. Amanhã libera de novo.`, 429)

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
  while (anteriores[0]?.papel === 'assistant') anteriores.shift() // resposta sem a pergunta só confunde

  const contexto = `Hoje é ${data(dia)}. Você fala com ${u.nome}, perfil ${PAPEIS[u.papel].nome}.` +
    (obra ? ` A pessoa está com esta obra aberta: ${JSON.stringify({ id: obra.id, nome: obra.nome })}.` : ' Nenhuma obra aberta; se a pergunta for sobre uma obra, consulte listar_obras.')

  const cliente = new OpenAI({ timeout: 90_000, maxRetries: 1 }), disponiveis = ferramentas(u)
  const prazo = AbortSignal.any([req.signal, AbortSignal.timeout(110_000)]) // sobra tempo para gravar antes do maxDuration
  const feitas = new Set<string>()
  const dialogo: OpenAI.Responses.ResponseInput = [...anteriores.map((m) => ({ role: m.papel, content: m.conteudo })), { role: 'user' as const, content: pergunta }]

  const cod = new TextEncoder()
  const saida = new ReadableStream({
    async start(c) {
      const enviar = (o: object) => { try { c.enqueue(cod.encode(JSON.stringify(o) + '\n')) } catch { /* a pessoa fechou a página */ } }
      let texto = '', entrada = 0, saidaTokens = 0, recusou = false, cortou = false
      enviar({ t: 'inicio', conversa_id: conversa })
      try {
        for (let passo = 1, ultima = false; !ultima; passo++) {
          ultima = passo === MAX_PASSOS || entrada > MAX_ENTRADA
          if (texto && !texto.endsWith('\n')) { texto += '\n\n'; enviar({ t: 'texto', v: '\n\n' }) }
          const eventos = await cliente.responses.create({
            model: MODELO, stream: true, max_output_tokens: 16_000, reasoning: { effort: 'medium' },
            // A conversa fica só no nosso banco; o raciocínio volta cifrado para seguir entre uma consulta e outra.
            store: false, include: ['reasoning.encrypted_content'],
            instructions: `${INSTRUCOES}\n\n${contexto}`, input: dialogo,
            tools: disponiveis.map((f) => f.definicao), tool_choice: ultima ? 'none' : 'auto', safety_identifier: codigoAnonimo(u.id),
          }, { signal: prazo })
          let r: OpenAI.Responses.Response | undefined
          for await (const ev of eventos) {
            if (ev.type === 'response.output_item.added' && ev.item.type === 'function_call') enviar({ t: 'consulta', v: ev.item.name })
            if (ev.type === 'response.output_text.delta') { texto += ev.delta; enviar({ t: 'texto', v: ev.delta }) }
            if (ev.type === 'response.refusal.delta') recusou = true
            if (ev.type === 'response.completed' || ev.type === 'response.incomplete' || ev.type === 'response.failed') r = ev.response
          }
          entrada += r?.usage?.input_tokens ?? 0
          saidaTokens += r?.usage?.output_tokens ?? 0
          if (!r || r.status === 'failed') throw Object.assign(new Error(), { name: `resposta ${r?.error?.code ?? 'interrompida'}` })
          if (recusou || r.incomplete_details?.reason === 'content_filter') { recusou = true; enviar({ t: 'erro', v: 'O assistente não pode responder a essa pergunta. Tente perguntar de outro jeito.' }); break }
          if (r.status === 'incomplete') { cortou = true; enviar({ t: 'erro', v: 'A resposta ficou longa e foi cortada. Peça para continuar.' }); break }
          const pedidos = r.output.filter((o) => o.type === 'function_call')
          if (!pedidos.length) break
          dialogo.push(...r.output.filter((o) => o.type === 'reasoning' || o.type === 'message' || o.type === 'function_call'))
          for (const [i, p] of pedidos.entries()) {
            const chave = `${p.name} ${p.arguments}`
            let output = 'Limite de consultas por vez. Use o que já tem ou peça menos.'
            if (feitas.has(chave)) output = 'Consulta repetida: use o resultado que já recebeu.'
            else if (i < MAX_CONSULTAS) {
              feitas.add(chave)
              const f = disponiveis.find((x) => x.nome === p.name)
              output = f ? await f.executar(p.arguments).catch((e) => { console.error('[assistente] consulta', p.name.slice(0, 40), (e as Error)?.name); return 'A consulta falhou.' }) : 'Ferramenta inexistente.'
              if (output.length > MAX_LETRAS) output = `${output.slice(0, MAX_LETRAS)}… (cortado: há mais dados que não aparecem aqui; avise a pessoa e indique a tela)`
            }
            dialogo.push({ type: 'function_call_output', call_id: p.call_id, output })
          }
        }
        if (!texto.trim() && !recusou && !cortou) enviar({ t: 'erro', v: 'A resposta veio vazia. Tente perguntar de outro jeito.' })
      } catch (e) {
        if (!req.signal.aborted) {
          console.error('[assistente]', erroParaLog(e))
          enviar({ t: 'erro', v: explicarErroIA(e, 'O assistente falhou no meio da resposta. Tente de novo.') })
        }
      }
      await Promise.all([
        texto.trim() && comEmpresa(u, (q) => q(`insert into mensagens (conversa_id, papel, conteudo) values ($1, 'assistant', $2)`, [conversa, texto.trim()])),
        somarTokens(u.empresa_id, dia, entrada, saidaTokens),
      ]).catch((e) => console.error('[assistente] ao salvar', semDados(e)))
      try { c.close() } catch { /* já fechado */ }
    },
  })
  return new Response(saida, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' } })
}
