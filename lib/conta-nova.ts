import { sistema, type Consulta } from '@/lib/banco'
import { dentroDoLimite } from '@/lib/limites'

/**
 * Freios de quem se cadastra sozinho pelo site. Os "juntas" somam todas as contas novas: criar mais contas não rende
 * mais espaço nem mais IA, e o que elas gastam nunca sai da cota de uma empresa liberada.
 * Guardado conta o que existe agora; enviado por dia não volta ao apagar, porque o banco demora a devolver o espaço.
 */
export const CONTA_NOVA = {
  obras: 5, presencas: 5000, cadastrosPorDia: 30, iaPorDia: 5, iaJuntasPorDia: 100,
  fotosMB: 40, fotosJuntasMB: 150, fotosDiaMB: 40, fotosJuntasDiaMB: 100, dadosDiaMB: 4, dadosJuntasDiaMB: 40,
  /** Com o banco acima disto, ninguém novo se cadastra e conta nova só apaga: sobra espaço para as outras. O plano grátis do Supabase para em 500 MB. */
  bancoMB: Number(process.env.BANCO_CHEIO_MB) || 300,
}
const MB = 1024 * 1024, DIA = 86_400

export const contaNova = async (q: Consulta) => (await q<{ sim: boolean }>('select app_conta_nova() as sim'))[0].sim
export const bancoCheio = async (q: Consulta) => (await q<{ b: number }>('select pg_database_size(current_database())::bigint as b'))[0].b > CONTA_NOVA.bancoMB * MB

export const SEM_ESPACO = 'O espaço para contas novas acabou por enquanto. Dá para ver e excluir; para gravar, tente mais tarde.'
/** Confere de novo DENTRO da transação, antes de gravar: pedidos juntos passam todos na conferência de fora. */
export const contaNovaSemEspaco = async (q: Consulta) => (await contaNova(q)) && (await bancoCheio(q))

/** Motivo para a conta nova não gravar agora, ou null. Chamar antes de abrir a transação, em tudo que grava; apagar não passa por aqui. */
export async function freioContaNova(empresaId: string, tipo: 'dados' | 'fotos', bytes: number) {
  const cheio = await sistema(async (q) => {
    const [e] = await q<{ conta_nova: boolean }>('select conta_nova from empresas where id = $1', [empresaId])
    return e?.conta_nova ? bancoCheio(q) : null
  })
  if (cheio === null) return null
  if (cheio) return SEM_ESPACO
  // Cada gravação custa pelo menos 8 KB, e o texto digitado pesa em dobro ou mais dentro do banco (índices).
  const kb = Math.ceil(tipo === 'fotos' ? bytes / 1024 : 8 + (3 * bytes) / 1024)
  const [meu, juntas] = tipo === 'fotos' ? [CONTA_NOVA.fotosDiaMB, CONTA_NOVA.fotosJuntasDiaMB] : [CONTA_NOVA.dadosDiaMB, CONTA_NOVA.dadosJuntasDiaMB]
  // Primeiro a própria cota: quem já estourou a sua não gasta a das outras.
  if (!(await dentroDoLimite(`${tipo}-nova:${empresaId}`, meu * 1024, DIA, kb))) return `Conta nova tem um limite de ${tipo === 'fotos' ? 'fotos' : 'registros'} por dia, e o de hoje acabou. Tente de novo amanhã.`
  if (!(await dentroDoLimite(`${tipo}-novas`, juntas * 1024, DIA, kb))) return 'As contas novas já usaram o espaço de hoje. Tente de novo amanhã.'
  return null
}

/** Motivo para não guardar a foto, ou null se cabe. Na mesma transação do insert. */
export async function semEspacoParaFoto(q: Consulta, bytes: number) {
  if (!(await contaNova(q))) return null
  const [e] = await q<{ minhas: number; todas: number }>('select * from app_fotos_contas_novas()')
  if (e.minhas + bytes > CONTA_NOVA.fotosMB * MB) return `Conta nova guarda até ${CONTA_NOVA.fotosMB} MB de fotos. Exclua um diário antigo com fotos ou envie sem foto.`
  if (e.todas + bytes > CONTA_NOVA.fotosJuntasMB * MB) return 'O espaço de fotos das contas novas acabou por enquanto. O diário foi salvo sem esta foto.'
  return null
}
