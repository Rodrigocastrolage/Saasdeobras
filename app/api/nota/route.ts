import Anthropic from '@anthropic-ai/sdk'
import { ehPdf, ehXml, tipoDeImagem } from '@/lib/arquivo'
import { comEmpresa } from '@/lib/banco'
import { lerCorpo } from '@/lib/corpo'
import { data } from '@/lib/formato'
import { iaLigada, LIMITE_DIARIO } from '@/lib/ia'
import { dentroDoLimite } from '@/lib/limites'
import { decodificarXml, lerNotaXml, NotaInvalida, sugerirMateriais, type MaterialDaObra, type NotaLida, type NotaParaConferir } from '@/lib/nota'
import { lerNotaComIA, montarNota } from '@/lib/nota-ia'
import { buscarObra } from '@/lib/obra'
import { mesmaOrigem } from '@/lib/origem'
import { pode } from '@/lib/permissoes'
import { usuarioAtual } from '@/lib/sessao'
import { reservarUso, somarTokens } from '@/lib/uso'

export const maxDuration = 120
const MAXIMO = 4 * 1024 * 1024, MAXIMO_XML = 1024 * 1024
const erro = (mensagem: string, status: number) => Response.json({ erro: mensagem }, { status })

/** Lê a nota e devolve para conferência. Nada é gravado aqui: quem lança é a pessoa, em lancarNota. O arquivo não fica guardado. */
export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return erro('Origem não permitida.', 403)
  const u = await usuarioAtual()
  if (!u) return erro('Entre de novo para continuar.', 401)
  if (!pode(u, 'financeiro')) return erro('Seu perfil não tem permissão para isso.', 403)
  if (!(await dentroDoLimite(`nota:${u.id}`, 10, 60))) return erro('Muitas notas seguidas. Espere um minuto.', 429)
  const obraId = new URL(req.url).searchParams.get('obra') ?? ''
  const obra = await comEmpresa(u, (q) => buscarObra(q, obraId))
  if (!obra) return erro('Obra não encontrada.', 404)
  const dados = await lerCorpo(req, MAXIMO)
  if (!dados) return erro('Arquivo grande demais (máximo 4 MB).', 413)

  let nota: NotaLida
  try {
    const imagem = tipoDeImagem(dados)
    if (imagem || ehPdf(dados)) {
      if (!iaLigada()) return erro('Ler foto e PDF ainda não foi ligado: falta a chave da IA no servidor. O arquivo XML da nota já funciona.', 503)
      const dia = await reservarUso(u.empresa_id)
      if (!dia) return erro(`Sua empresa usou as ${LIMITE_DIARIO} consultas à IA de hoje. O arquivo XML da nota continua funcionando.`, 429)
      const { uso, cortada, bruta } = await lerNotaComIA(dados, imagem ?? 'application/pdf', req.signal)
      await somarTokens(u.empresa_id, dia, uso.entrada, uso.saida)
      if (cortada) return erro('Essa nota é longa demais para ler por foto ou PDF. Use o arquivo XML ou envie uma página por vez.', 422)
      if (!bruta) return erro('Não consegui ler essa nota. Tente outra foto, mais de perto e sem sombra.', 422)
      nota = montarNota(bruta)
    } else if (ehXml(dados)) {
      if (dados.length > MAXIMO_XML) return erro('XML grande demais (máximo 1 MB).', 413)
      nota = lerNotaXml(decodificarXml(dados))
    } else return erro('Envie a foto, o PDF ou o arquivo XML da nota.', 415)
  } catch (e) {
    if (e instanceof NotaInvalida) return erro(e.message, 422)
    if (req.signal.aborted) return erro('Leitura cancelada.', 499)
    console.error('[nota]', e instanceof Anthropic.APIError ? `${e.status} ${e.requestID}` : (e as Error)?.name)
    return erro(e instanceof Anthropic.AuthenticationError ? 'A chave da IA configurada no servidor foi recusada.'
      : e instanceof Anthropic.RateLimitError ? 'O serviço de IA está cheio agora. Tente em um minuto.' : 'Não consegui ler essa nota agora. Tente de novo.', 502)
  }

  const { materiais, antes, repetida } = await comEmpresa(u, async (q) => ({
    materiais: await q<MaterialDaObra>('select m.id, m.nome, m.unidade, e.nome as etapa from materiais m left join etapas e on e.id = m.etapa_id where m.obra_id = $1', [obra.id]),
    antes: await q<{ item: string; material_id: string }>(
      `select distinct on (item) item, material_id from movimentos, unnest(nota_itens) as item where obra_id = $1 order by item, criado_em desc`, [obra.id]),
    repetida: nota.identidade ? (await q<{ data: string }>(`select data from movimentos where obra_id = $1 and nota = $2 limit 1`, [obra.id, nota.identidade]))[0] : undefined,
  }))
  const lembrados = new Map(antes.map((a) => [a.item, a.material_id]))
  const resposta: NotaParaConferir = {
    // Nota sem número ganha um código só desta leitura: reenviar a mesma conferência não lança duas vezes.
    ...nota, identidade: nota.identidade || `leitura/${crypto.randomUUID()}`,
    sugestoes: sugerirMateriais(nota.itens.map((i) => i.descricao), materiais, lembrados), repetida: repetida ? data(repetida.data) : null,
  }
  return Response.json(resposta, { headers: { 'Cache-Control': 'no-store' } })
}
