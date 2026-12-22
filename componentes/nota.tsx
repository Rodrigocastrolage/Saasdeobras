'use client'
import Link from 'next/link'
import { startTransition, useState } from 'react'
import { lancarNota } from '@/acoes/obras'
import { useAcao } from '@/componentes/acao'
import { Atualizar } from '@/componentes/atualizar'
import { dinheiro, lerNumero, quantidade } from '@/lib/formato'
import { reduzirFoto } from '@/lib/imagem'
import { converter, unidadePadrao, type ItemLido, type MaterialDaObra, type NotaParaConferir } from '@/lib/nota'

const br = (n: number) => String(n).replace('.', ',')
type Linha = { lido: ItemLido; material: string; quantidade: string; total: string; nome: string; unidade: string; sugerido: boolean }

function escolher(l: Linha, material: string, materiais: MaterialDaObra[]): Linha {
  const m = materiais.find((x) => x.id === material)
  const q = m ? converter(l.lido.quantidade, l.lido.unidade, m.unidade) : l.lido.quantidade
  return { ...l, material, sugerido: false, quantidade: l.lido.quantidade ? br(q ?? l.lido.quantidade) : '' }
}

export function LerNota({ obraId, materiais, hoje, foto }: { obraId: string; materiais: MaterialDaObra[]; hoje: string; foto: boolean }) {
  const [nota, setNota] = useState<{ vez: number; lida: NotaParaConferir } | null>(null)
  const [estado, setEstado] = useState<{ lendo?: boolean; erro?: string }>({})
  async function ler(a: File) {
    setEstado({ lendo: true })
    try {
      const imagem = a.type.startsWith('image/')
      // Letra de nota é pequena: a foto vai maior que a do diário.
      const corpo = imagem ? await reduzirFoto(a, 2400, 0.85).catch(() => null) : a
      if (!corpo) return setEstado({ erro: 'Não consegui abrir essa foto. Tente uma JPG ou PNG.' })
      if (corpo.size > 4 * 1024 * 1024) return setEstado({ erro: 'Arquivo grande demais (máximo 4 MB).' })
      const r = await fetch(`/api/nota?obra=${obraId}`, { method: 'POST', body: corpo })
      const j = await r.json().catch(() => null)
      if (!r.ok || !j) return setEstado({ erro: j?.erro ?? 'Não consegui ler essa nota agora. Tente de novo.' })
      setNota((n) => ({ vez: (n?.vez ?? 0) + 1, lida: j }))
      setEstado({})
    } catch { setEstado({ erro: 'Não deu para enviar. Confira a conexão e tente de novo.' }) }
  }
  if (nota) return <Conferir key={nota.vez} obraId={obraId} nota={nota.lida} materiais={materiais} hoje={hoje} outra={() => setNota(null)} />
  return (
    <section className="folha">
      <h2>Envie a nota de compra</h2>
      <p className="suave">O sistema lê os itens e preenche para você. Nada é lançado antes de você conferir e confirmar.</p>
      <label className="soltar">
        <strong>{estado.lendo ? 'Lendo a nota…' : foto ? 'Tirar foto ou escolher arquivo' : 'Escolher o arquivo XML'}</strong>
        <span className="suave pequeno">{estado.lendo ? 'Foto e PDF podem levar cerca de um minuto.' : foto ? 'Foto, PDF ou XML, até 4 MB' : 'Até 1 MB'}</span>
        <input type="file" className="oculto" aria-label="Arquivo da nota" disabled={estado.lendo} accept={`${foto ? 'image/*,application/pdf,' : ''}.xml,text/xml,application/xml`}
          onChange={(e) => { const a = e.target.files?.[0]; e.target.value = ''; if (a) ler(a) }} />
      </label>
      <div role="status" aria-live="polite">{estado.erro && <p className="aviso erro">{estado.erro}</p>}</div>
      <p className="suave pequeno">{foto
        ? 'O XML é o mais certeiro: peça ao fornecedor. A foto ou o PDF vai inteiro para a OpenAI (ChatGPT), empresa de IA fora do Brasil, com os dados que aparecem na nota. A IA pode errar: confira os números. O XML não é enviado a ela.'
        : 'O XML costuma vir no e-mail do fornecedor junto com a nota. Ler foto e PDF depende da chave da IA, que ainda não foi configurada.'}</p>
      <p><Link href={`/app/obras/${obraId}/materiais`}>Voltar para Materiais</Link></p>
    </section>
  )
}

function Conferir({ obraId, nota, materiais, hoje, outra }: { obraId: string; nota: NotaParaConferir; materiais: MaterialDaObra[]; hoje: string; outra: () => void }) {
  const [estado, enviar, pendente] = useAcao(lancarNota)
  const [linhas, setLinhas] = useState<Linha[]>(() => nota.itens.map((lido, i) => {
    const base: Linha = { lido, material: '', quantidade: '', total: lido.total_centavos ? (lido.total_centavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '', nome: lido.descricao.slice(0, 120), unidade: unidadePadrao(lido.unidade), sugerido: false }
    const s = nota.sugestoes[i]
    return { ...escolher(base, s && materiais.some((m) => m.id === s) ? s : '', materiais), sugerido: !!s }
  }))
  const mudar = (i: number, p: Partial<Linha>) => setLinhas((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)))

  if (estado?.ok) return (
    <section className="folha" role="status">
      <h2>Pronto</h2>
      <p className="aviso ok">{estado.ok}</p>
      {estado.alerta && <p className="aviso atencao">{estado.alerta}</p>}
      <div className="acoes"><Link className="botao" href={`/app/obras/${obraId}/materiais`}>Ver materiais</Link><button type="button" className="botao discreto" onClick={outra}>Ler outra nota</button></div>
    </section>
  )

  const valendo = linhas.filter((l) => l.material !== 'pular')
  const soma = valendo.reduce((s, l) => s + (Math.round(lerNumero(l.total) * 100) || 0), 0)
  const itens = JSON.stringify(valendo.map((l) => ({ material: l.material, descricao: l.lido.descricao, nome: l.nome, unidade: l.unidade, quantidade: l.quantidade, total: l.total })))
  return (
    <form className="formulario" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => enviar(fd)) }}>
      <input type="hidden" name="obra_id" value={obraId} /><input type="hidden" name="nota" value={nota.identidade} /><input type="hidden" name="itens" value={itens} />
      <section className="folha">
        <h2>Confira a nota{nota.numero && ` ${nota.numero}`}</h2>
        {nota.repetida && <div className="aviso erro"><p>Essa nota já foi lançada nesta obra, com data de {nota.repetida}.</p>
          <label className="caixa"><input type="checkbox" name="repetir" required />Lançar mesmo assim</label></div>}
        {nota.avisos.map((a) => <p key={a} className="aviso atencao">{a}</p>)}
        <div className="campos">
          <label>Fornecedor<input name="fornecedor" maxLength={120} defaultValue={nota.fornecedor} /></label>
          <label>Data da compra<input name="data" type="date" required max={hoje} defaultValue={nota.data ?? ''} /></label>
        </div>
      </section>
      <section className="folha">
        <h2>Itens</h2>
        <p className="suave pequeno">Ligue cada item da nota ao material da obra. Na próxima nota, o sistema lembra da sua escolha.</p>
        <ul className="itens-nota">{linhas.map((l, i) => {
          const m = materiais.find((x) => x.id === l.material), pulado = l.material === 'pular'
          const semConversao = m && converter(l.lido.quantidade, l.lido.unidade, m.unidade) === null
          return (
            <li key={i}>
              <div className={pulado ? 'pulado' : ''}><h3>{l.lido.descricao}</h3>
                <p className="suave pequeno">Na nota: {l.lido.quantidade ? quantidade(l.lido.quantidade, l.lido.unidade) : 'quantidade não lida'}, {l.lido.total_centavos ? dinheiro(l.lido.total_centavos) : 'sem valor'}</p></div>
              <div className="campos">
                <label className="toda">Material da obra
                  <select required value={l.material} onChange={(e) => setLinhas((ls) => ls.map((x, j) => (j === i ? escolher(x, e.target.value, materiais) : x)))}>
                    <option value="" disabled>Escolha</option>
                    {materiais.map((x) => <option key={x.id} value={x.id}>{x.nome}{x.etapa && `, ${x.etapa}`} ({x.unidade})</option>)}
                    <option value="novo">Criar material novo</option>
                    <option value="pular">Não lançar este item</option>
                  </select>
                </label>
                {l.material === 'novo' && <>
                  <label>Nome do material<input required maxLength={120} value={l.nome} onChange={(e) => mudar(i, { nome: e.target.value })} /></label>
                  <label>Unidade<input required maxLength={20} value={l.unidade} onChange={(e) => mudar(i, { unidade: e.target.value })} /></label>
                </>}
                {!pulado && <>
                  <label>Quantidade{m && ` (${m.unidade})`}<input inputMode="decimal" required value={l.quantidade} onChange={(e) => mudar(i, { quantidade: e.target.value })} /></label>
                  <label>Valor total (R$)<input inputMode="decimal" required value={l.total} onChange={(e) => mudar(i, { total: e.target.value })} /></label>
                </>}
              </div>
              {l.sugerido && <p className="suave pequeno">Material sugerido pelo nome. Confira se é esse mesmo.</p>}
              {semConversao && <p className="aviso atencao">A nota está em “{l.lido.unidade}” e o material em “{m.unidade}”. Confira a quantidade.</p>}
            </li>)
        })}</ul>
      </section>
      <section className="folha">
        <p className="linha"><span>Total a lançar</span><strong className="mono">{dinheiro(soma)}</strong></p>
        {nota.total_centavos !== null && <p className="linha suave"><span>Total da nota</span><span className="mono">{dinheiro(nota.total_centavos)}</span></p>}
        <div className="acoes"><button className="botao" disabled={pendente || !valendo.length}>{pendente ? 'Aguarde…' : 'Confirmar e lançar'}</button><button type="button" className="botao discreto" disabled={pendente} onClick={outra}>Cancelar</button></div>
        <div role="status" aria-live="polite">{estado?.erro && <p className="aviso erro">{estado.erro}</p>}{estado?.atualizar && <Atualizar />}</div>
      </section>
    </form>
  )
}
