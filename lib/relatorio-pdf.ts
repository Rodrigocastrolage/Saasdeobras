import PDFDocument from 'pdfkit'
import { limparJpeg } from '@/lib/arquivo'
import { APP, data, dinheiro, numero, plural } from '@/lib/formato'
import { CLIMAS } from '@/lib/obra'
import type { DadosRelatorio } from '@/lib/relatorio'

const TINTA = '#111827', SUAVE = '#5b6474', LINHA = '#d9dde5', AZUL = '#2563eb', RECUO = '#eceef2'
const MAX_PAGINAS = 80
const M = 48, L = 595.28 - 2 * M, FIM = 841.89 - 64

/** As fontes do PDF só têm letras latinas: emoji e símbolo estranho sairiam como sujeira. */
const EXTRAS = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'
export const limpar = (s: string) => [...s.normalize('NFC').replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replaceAll('−', '-').replace(/[\u202f\u2009]/g, ' ')]
  .filter((c) => { const n = c.codePointAt(0)!; return c === '\n' || (n >= 32 && n < 127) || (n >= 160 && n <= 255 && n !== 173) || EXTRAS.includes(c) }).join('')

export async function gerarPdf(d: DadosRelatorio, empresa: string) {
  const p = new PDFDocument({ size: 'A4', margins: { top: M, left: M, right: M, bottom: 40 }, bufferPages: true, info: { Title: limpar(`Relatório da obra ${d.obra.nome}`), Author: limpar(empresa), Creator: APP } })
  const partes: Buffer[] = []
  const pronto = new Promise<Buffer>((ok, falha) => { p.on('data', (b: Buffer) => partes.push(b)); p.on('end', () => ok(Buffer.concat(partes))); p.on('error', falha) })
  let y = M

  const caber = (altura: number) => { if (y + altura > FIM) { p.addPage(); y = M } }
  type Estilo = { tam?: number; cor?: string; forte?: boolean; depois?: number }
  const fonte = ({ tam = 10, cor = TINTA, forte }: Estilo) => p.font(forte ? 'Helvetica-Bold' : 'Helvetica').fontSize(tam).fillColor(cor)
  const cheio = () => p.bufferedPageRange().count >= MAX_PAGINAS
  const larguras = new Map<string, number>()
  const largura = (c: string, e: Estilo) => {
    const chave = `${e.forte ? 'b' : ''}${e.tam ?? 10}${c}`
    let v = larguras.get(chave)
    if (v === undefined) larguras.set(chave, v = p.widthOfString(c))
    return v
  }
  /**
   * Escreve um parágrafo. A quebra de linha é feita aqui, numa passada só: a do pdfkit mede de novo a cada letra
   * quando não acha onde cortar (só pontuação, só espaço, palavra gigante), e um diário assim prendia o servidor.
   */
  const texto = (s: string, e: Estilo = {}) => {
    fonte(e)
    const alt = p.currentLineHeight(true) + 2
    const escrever = (linha: string) => {
      if (y + alt > FIM) { if (cheio()) return false; p.addPage(); y = M; fonte(e) }
      if (linha.trim()) p.text(linha.trimEnd(), M, y, { lineBreak: false })
      y += alt
      return true
    }
    for (const linha of limpar(s).replace(/\n{3,}/g, '\n\n').replace(/ {2,}/g, '  ').split('\n')) {
      let de = 0, corte = 0, w = 0, wCorte = 0 // corte = depois do último espaço
      for (let i = 0; i < linha.length; i++) {
        const lc = largura(linha[i], e)
        if (w + lc > L && linha[i] !== ' ' && i > de) {
          const ate = corte > de ? corte : i
          if (!escrever(linha.slice(de, ate))) return
          w = ate === i ? 0 : w - wCorte
          de = ate
        }
        w += lc
        if (linha[i] === ' ') { corte = i + 1; wCorte = w }
      }
      if (!escrever(linha.slice(de))) return
    }
    y += e.depois ?? 0
  }
  const titulo = (s: string) => { caber(70); y += 14; texto(s, { tam: 13, forte: true, depois: 6 }) }
  const barra = (pct: number, x: number, larg: number, em: number, alt = 6) => {
    p.roundedRect(x, em, larg, alt, alt / 2).fill(RECUO)
    if (pct > 0) p.roundedRect(x, em, Math.max(alt, (larg * Math.min(100, pct)) / 100), alt, alt / 2).fill(AZUL)
  }

  // ---- Cabeçalho
  texto(empresa, { tam: 10, cor: SUAVE, forte: true, depois: 4 })
  texto(d.obra.nome, { tam: 20, forte: true, depois: 2 })
  if (d.obra.endereco) texto(d.obra.endereco, { cor: SUAVE })
  texto(`Relatório de ${data(d.de)} a ${data(d.ate)}`, { cor: SUAVE, depois: 12 })
  if (d.mensagem) texto(d.mensagem, { tam: 11, depois: 10 })

  // ---- Números principais
  caber(64)
  const caixas: [string, string][] = [['Obra pronta', `${numero(Math.floor(d.progresso))}%`]]
  if (d.avanco !== null) caixas.push(['Avanço no período', `+ ${numero(Math.round(d.avanco * 10) / 10)}%`])
  caixas.push(['Entrega combinada', data(d.obra.fim_previsto)])
  if (d.previsao) caixas.push(['Previsão no ritmo atual', data(d.previsao)])
  const larg = (L - 10 * (caixas.length - 1)) / caixas.length
  for (const [i, [rotulo, valor]] of caixas.entries()) {
    const x = M + i * (larg + 10)
    p.roundedRect(x, y, larg, 48, 6).lineWidth(0.75).stroke(LINHA)
    fonte({ tam: 8, cor: SUAVE }).text(rotulo, x + 10, y + 10, { width: larg - 20, lineBreak: false })
    fonte({ tam: 15, forte: true }).text(valor, x + 10, y + 23, { width: larg - 20, lineBreak: false })
  }
  y += 60
  barra(d.progresso, M, L, y, 8); y += 14

  if (d.etapas.length) {
    titulo('Etapas')
    for (const e of d.etapas) {
      if (cheio()) break
      const nome = limpar(e.nome)
      const alt = Math.max(20, fonte({}).heightOfString(nome, { width: 190 }) + 8)
      caber(alt)
      fonte({}).text(nome, M, y, { width: 190 })
      barra(e.progresso, M + 205, 150, y + 2)
      fonte({ forte: true }).text(`${numero(Math.floor(e.progresso))}%`, M + 362, y, { width: 36, align: 'right', lineBreak: false })
      fonte({ tam: 8, cor: SUAVE }).text(e.progresso >= 100 ? 'pronta' : `até ${data(e.fim)}`, M + 405, y + 1, { width: L - 405, align: 'right', lineBreak: false })
      y += alt
    }
  }

  if (d.dinheiro) {
    titulo('Valores da obra')
    for (const [rotulo, v] of [['Orçamento', d.dinheiro.orcamento], ['Recebido até agora', d.dinheiro.recebido], ['Gasto até agora', d.dinheiro.gasto]] as const) {
      caber(20)
      fonte({}).text(rotulo, M, y, { width: L / 2, lineBreak: false })
      fonte({ forte: true }).text(limpar(dinheiro(v)), M + L / 2, y, { width: L / 2, align: 'right', lineBreak: false })
      p.moveTo(M, y + 15).lineTo(M + L, y + 15).lineWidth(0.5).stroke(LINHA)
      y += 21
    }
  }

  titulo('O que foi feito')
  if (!d.diarios.length) texto('Nenhum registro no diário neste período.', { cor: SUAVE })
  else if (d.dias.parados) texto(`${plural(d.dias.parados, 'dia sem condição', 'dias sem condição')} de trabalho no período.`, { cor: SUAVE, depois: 6 })
  let escritos = 0
  for (const r of d.diarios) {
    if (cheio()) break
    escritos++
    caber(44)
    const manha = CLIMAS[r.clima_manha as keyof typeof CLIMAS], tarde = CLIMAS[r.clima_tarde as keyof typeof CLIMAS]
    texto([data(r.data), manha === tarde ? manha : `${manha} / ${tarde}`, r.equipe && plural(r.equipe, 'pessoa', 'pessoas'), !r.praticavel && 'sem condição de trabalho'].filter(Boolean).join('  ·  '), { tam: 9, forte: true, cor: SUAVE, depois: 1 })
    texto(r.atividades, { depois: r.ocorrencias ? 1 : 8 })
    if (r.ocorrencias) texto(`Ocorrência: ${r.ocorrencias}`, { depois: 8 })
  }
  if (cheio()) { // passou do limite: avisa em vez de cortar calado
    p.addPage(); y = M
    fonte({ cor: SUAVE }).text(`O diário deste período é longo demais e foi encurtado aqui. Dias no relatório: ${escritos} de ${d.dias.total}. Gere períodos menores para ver tudo.`, M, y, { width: L })
    y += 40
  } else if (d.dias.total > escritos) texto(`E mais ${plural(d.dias.total - escritos, 'dia registrado', 'dias registrados')} antes disso.`, { cor: SUAVE })

  // ---- Fotos em duas colunas
  const imagens = d.fotos.flatMap((f) => {
    const jpeg = limparJpeg(f.dados)
    if (!jpeg) return []
    try { return [{ data: f.data, img: (p as unknown as { openImage(b: Buffer): { width: number; height: number } }).openImage(Buffer.from(jpeg)) }] } catch { return [] } // foto corrompida fica de fora
  }).filter(({ img }) => img.width > 0 && img.height > 0)
  if (imagens.length) {
    const col = (L - 14) / 2, alt = 178
    caber(alt + 60)
    titulo('Fotos')
    for (const [i, f] of imagens.entries()) {
      if (i % 2 === 0) caber(alt + 24)
      const x = M + (i % 2) * (col + 14)
      p.image(f.img as never, x, y, { fit: [col, alt], align: 'center', valign: 'center' })
      fonte({ tam: 8, cor: SUAVE }).text(data(f.data), x, y + alt + 4, { width: col, align: 'center', lineBreak: false })
      if (i % 2 === 1 || i === imagens.length - 1) y += alt + 24
    }
  }

  const { count } = p.bufferedPageRange()
  for (let i = 0; i < count; i++) {
    p.switchToPage(i)
    p.page.margins.bottom = 0 // sem isto o rodapé abriria outra página
    fonte({ tam: 8, cor: SUAVE }).text(limpar(`${empresa}  ·  gerado em ${data(d.ate)} no ${APP}`), M, 841.89 - 36, { width: L - 60, height: 10, ellipsis: true })
    p.text(`${i + 1} de ${count}`, M + L - 60, 841.89 - 36, { width: 60, align: 'right', lineBreak: false })
  }
  p.end()
  return pronto
}
