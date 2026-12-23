'use client'
import { useEffect, useState } from 'react'
import { apagarContexto } from '@/lib/fila'

const MARCA = 'avisos-de'
const bytes = (b64: string) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const mandar = (metodo: 'POST' | 'DELETE', corpo: unknown) => fetch('/api/avisos', { method: metodo, body: JSON.stringify(corpo), signal: AbortSignal.timeout(15_000) })
const inscricaoAtual = async () => (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription() ?? null
const marca = { ler: () => { try { return localStorage.getItem(MARCA) } catch { return null } }, gravar: (v: string | null) => { try { if (v) localStorage.setItem(MARCA, v); else localStorage.removeItem(MARCA) } catch { /* sem armazenamento */ } } }

/** O navegador troca o endereço do aparelho de tempos em tempos: reenvia uma vez por dia para quem ligou. */
export async function renovarInscricao(usuario: string) {
  const [quem, dia] = (marca.ler() ?? '').split('|'), hoje = new Date().toDateString()
  if (quem && quem !== usuario) return desligar() // aparelho compartilhado: o aviso de uma pessoa não aparece para outra
  if (!quem || dia === hoje) return
  const i = await inscricaoAtual()
  if (i && (await mandar('POST', i)).ok) marca.gravar(`${usuario}|${hoje}`)
}

async function desligar() {
  const i = await inscricaoAtual()
  // O aparelho primeiro: se o app fechar no meio, o aviso já parou. A marca só sai depois, para tentar de novo se falhar.
  if (i) await i.unsubscribe()
  marca.gravar(null)
  if (i) await mandar('DELETE', { endpoint: i.endpoint }).catch(() => {})
}

/** Ao sair, o aparelho deixa de receber avisos e esquece as obras. Diário não enviado fica, à espera da mesma pessoa. */
export function Sair({ acao, className }: { acao: () => Promise<void>; className: string }) {
  return <form action={async () => {
    await Promise.race([Promise.allSettled([desligar(), apagarContexto()]), new Promise((ok) => setTimeout(ok, 3000))])
    await acao()
  }}><button className={className}>Sair</button></form>
}

/** Na tela de entrada não há ninguém dentro: os nomes das obras saem do aparelho. */
export function EsquecerObras() {
  useEffect(() => { apagarContexto().catch(() => {}) }, [])
  return null
}

type Situacao = 'vendo' | 'ligado' | 'desligado' | 'bloqueado' | 'iphone' | 'nao-tem'
export function LigarAvisos({ usuario, chave }: { usuario: string; chave: string }) {
  const [s, setS] = useState<Situacao>('vendo'), [erro, setErro] = useState(''), [indo, setIndo] = useState(false)
  useEffect(() => {
    (async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
        return setS(/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1) ? 'iphone' : 'nao-tem')
      if (Notification.permission === 'denied') return setS('bloqueado')
      setS((await inscricaoAtual()) && marca.ler()?.startsWith(`${usuario}|`) ? 'ligado' : 'desligado')
    })().catch(() => setS('nao-tem'))
  }, [usuario])

  async function ligar() {
    setIndo(true); setErro('')
    try {
      const p = await Notification.requestPermission()
      if (p !== 'granted') return setS(p === 'denied' ? 'bloqueado' : 'desligado')
      await navigator.serviceWorker.register('/sw.js')
      const reg = await navigator.serviceWorker.ready
      const opcoes = { userVisibleOnly: true, applicationServerKey: bytes(chave) }
      // Inscrição antiga, feita com outra chave, impede a nova.
      const i = await reg.pushManager.subscribe(opcoes).catch(async () => { await (await reg.pushManager.getSubscription())?.unsubscribe(); return reg.pushManager.subscribe(opcoes) })
      const r = await mandar('POST', i)
      const resposta = await r.json().catch(() => null)
      if (!r.ok) return setErro(resposta?.erro ?? 'Não deu para ligar. Tente de novo.')
      marca.gravar(`${usuario}|${new Date().toDateString()}`); setS('ligado')
      if (resposta?.teste === false) setErro('O aparelho foi ligado, mas a mensagem de teste não saiu. Toque em Desligar e ligue de novo; se repetir, avise quem cuida do sistema.')
    } catch { setErro('Não deu para ligar os avisos neste navegador. Confira a internet e tente de novo.') } finally { setIndo(false) }
  }

  return (
    <>
      <p className="suave">Uma mensagem por dia, de manhã, só quando a obra pede atenção: material acabando, etapa atrasada, preço que subiu ou conta vencendo.</p>
      {s === 'desligado' && <div><button type="button" className="botao" disabled={indo} onClick={ligar}>{indo ? 'Ligando…' : 'Receber avisos neste aparelho'}</button></div>}
      {s === 'ligado' && <><p className="aviso ok">Avisos ligados neste aparelho.</p><div><button type="button" className="linkbotao" onClick={() => desligar().finally(() => setS('desligado'))}>Desligar</button></div></>}
      {s === 'bloqueado' && <p className="aviso atencao">As notificações deste site estão bloqueadas. Libere nos ajustes do navegador ou do aparelho e volte aqui.</p>}
      {s === 'iphone' && <div className="aviso atencao"><strong>No iPhone, falta um passo:</strong><ol className="passos"><li>Abra esta página no Safari e toque em Compartilhar.</li><li>Escolha “Adicionar à Tela de Início”.</li><li>Abra o Obra Certa pelo ícone novo, entre e volte aqui em Conta.</li></ol></div>}
      {s === 'nao-tem' && <p className="aviso atencao">Este navegador não recebe avisos. Use o Chrome, o Edge, o Firefox ou o Safari atualizado.</p>}
      {erro && <p role="alert" className="aviso erro">{erro}</p>}
    </>
  )
}
