import PDFDocument from 'pdfkit'
import type { DadosRecibo } from '@/lib/equipe-obra'
import { APP, data, dinheiro, plural } from '@/lib/formato'
import { limpar } from '@/lib/relatorio-pdf'

const LISTAR = 62 // dois meses de dias; acima disso, só o período

export function gerarRecibo(d: DadosRecibo, empresa: string) {
  const p = new PDFDocument({ size: 'A4', margin: 56, info: { Title: 'Recibo', Author: limpar(empresa), Creator: APP } })
  const partes: Buffer[] = []
  const pronto = new Promise<Buffer>((ok, falha) => { p.on('data', (b: Buffer) => partes.push(b)); p.on('end', () => ok(Buffer.concat(partes))); p.on('error', falha) })
  const L = 595.28 - 112
  const texto = (s: string, tam = 11, forte = false, espaco = 0.6) => p.font(forte ? 'Helvetica-Bold' : 'Helvetica').fontSize(tam).fillColor('#111827').text(limpar(s), { width: L }).moveDown(espaco)
  const linha = (nome: string, valor: string, forte = false) => {
    const y = p.y
    p.font(forte ? 'Helvetica-Bold' : 'Helvetica').fontSize(11).text(limpar(nome), 56, y, { width: L - 130 })
    const fim = p.y
    p.text(limpar(valor), 56 + L - 120, y, { width: 120, align: 'right' })
    p.x = 56; p.y = fim + 6
  }
  texto(empresa, 10, true, 0.2)
  texto(d.tipo === 'vale' ? 'Recibo de vale' : 'Recibo de pagamento', 20, true)
  texto(`Obra: ${[d.obra, d.endereco].filter(Boolean).join(', ')}`)
  texto(d.tipo === 'vale'
    ? `Recebi ${dinheiro(d.liquido)} como adiantamento, a descontar das próximas diárias.`
    : `Recebi por ${plural(d.dias.reduce((s, x) => s + x.dias, 0), 'dia trabalhado', 'dias trabalhados')}, de ${data(d.dias[0].data)} a ${data(d.dias.at(-1)!.data)}, os valores abaixo.`)
  if (d.dias.length && d.dias.length <= LISTAR) texto(`Dias: ${d.dias.map((x) => `${data(x.data).slice(0, 5)}${x.dias === 1 ? '' : ' (meio)'}`).join(', ')}.`, 10)
  p.moveDown(0.6)
  if (d.tipo === 'pagamento') {
    linha('Diárias', dinheiro(d.bruto))
    if (d.vales.length > 12) linha(`Desconto de ${d.vales.length} vales`, `- ${dinheiro(d.vales.reduce((s, v) => s + v.valor, 0))}`)
    else for (const v of d.vales) linha(`Desconto do vale de ${data(v.data)}`, `- ${dinheiro(v.valor)}`)
  }
  linha('Valor recebido', dinheiro(d.liquido), true)
  p.moveDown(1.5)
  texto(`Data: ${data(d.data)}`)
  p.moveDown(3)
  p.moveTo(56, p.y).lineTo(56 + 280, p.y).lineWidth(0.75).stroke('#111827').moveDown(0.4)
  texto(d.nome, 11, true, 0.1)
  if (d.funcao) texto(d.funcao, 10)
  p.end()
  return pronto
}
