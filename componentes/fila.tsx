'use client'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AO_MUDAR, comTrava, descartar, enviar, guardar, guardarContexto, pendentes, type Item } from '@/lib/fila'
import { renovarInscricao } from './avisos'
import { data, plural } from '@/lib/formato'

/** Fica em todas as telas: guarda o necessário para abrir sem internet e manda o que ficou esperando. */
export function Fila({ usuario, obras }: { usuario: string; obras: { id: string; nome: string }[] }) {
  const [itens, setItens] = useState<Item[]>([]), [motivo, setMotivo] = useState('')
  const rota = useRouter(), lista = JSON.stringify(obras), ocupada = useRef(false)

  const esvaziar = useCallback(async () => {
    if (ocupada.current) return
    ocupada.current = true
    let mudou = false, erro = ''
    try {
      await comTrava(async () => {
        for (const i of await pendentes(usuario)) {
          if (i.problema) continue
          const r = await enviar(i, guardar)
          if (r.tipo === 'depois') { erro = r.erro ?? ''; if (r.seguir) continue; break }
          mudou = true
          if (r.tipo === 'recusado') await guardar({ ...i, problema: r.erro })
          else if (r.aviso) await guardar({ ...i, problema: r.aviso })
          else await descartar(i.id)
        }
      })
      setItens(await pendentes(usuario)); setMotivo(erro)
    } catch { /* navegador sem armazenamento: o formulário avisa */ } finally { ocupada.current = false }
    if (mudou) rota.refresh()
  }, [usuario, rota])

  useEffect(() => { guardarContexto({ usuario, obras: JSON.parse(lista) }).catch(() => {}) }, [usuario, lista])
  useEffect(() => {
    navigator.serviceWorker?.register('/sw.js').then(() => renovarInscricao(usuario)).catch(() => {})
    const tentar = () => { if (document.visibilityState === 'visible') void esvaziar() }
    const reler = () => { pendentes(usuario).then(setItens, () => {}) }
    void esvaziar()
    window.addEventListener('online', tentar); document.addEventListener('visibilitychange', tentar); window.addEventListener(AO_MUDAR, reler)
    const relogio = setInterval(tentar, 60_000)
    return () => { window.removeEventListener('online', tentar); document.removeEventListener('visibilitychange', tentar); window.removeEventListener(AO_MUDAR, reler); clearInterval(relogio) }
  }, [esvaziar, usuario])

  const esperando = itens.filter((i) => !i.problema), problemas = itens.filter((i) => i.problema)
  if (!itens.length) return null
  return (
    <section className="folha fila" role="status">
      {esperando.length > 0 && <div className="linha"><p><strong>{plural(esperando.length, 'dia do diário guardado', 'dias do diário guardados')} neste aparelho.</strong> {motivo || 'Vai sozinho quando a internet voltar.'}</p>
        <button type="button" className="linkbotao" onClick={() => void esvaziar()}>Tentar agora</button></div>}
      {problemas.map((i) => <Problema key={i.id} i={i} aoSair={() => descartar(i.id).then(() => setItens((l) => l.filter((x) => x.id !== i.id)))} />)}
    </section>
  )
}

function Problema({ i, aoSair }: { i: Item; aoSair: () => void }) {
  const [copiado, setCopiado] = useState(false)
  const texto = `Diário de ${data(i.campos.data)}, ${i.obra}\nEquipe: ${i.campos.equipe}\nServiços: ${i.campos.atividades}${i.campos.ocorrencias ? `\nOcorrência: ${i.campos.ocorrencias}` : ''}`
  return (
    <div className="formulario junto">
      <p><strong>{i.gravado ? 'Diário' : 'Não entrou: diário'} de {data(i.campos.data)}, {i.obra}.</strong> {i.problema}</p>
      {!i.gravado && <p className="suave pequeno">{i.campos.atividades}</p>}
      <div className="acoes">
        {!i.gravado && <button type="button" className="linkbotao" onClick={() => navigator.clipboard.writeText(texto).then(() => setCopiado(true), () => {})}>{copiado ? 'Copiado' : 'Copiar o texto'}</button>}
        <button type="button" className="linkbotao apagar" onClick={() => { if (i.gravado || window.confirm(`Apagar deste aparelho o diário de ${data(i.campos.data)}${i.fotos.length ? ' e as fotos dele' : ''}?`)) aoSair() }}>{i.gravado ? 'Entendi' : 'Apagar'}</button>
      </div>
    </div>
  )
}
