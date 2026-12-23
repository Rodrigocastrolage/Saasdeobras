// Fila de diários no aparelho (IndexedDB). O mesmo banco é usado por public/offline.js, que roda sem o resto do sistema.
export type Item = { id: string; usuario: string; obra_id: string; obra: string; campos: Record<string, string>; fotos: { id: string; dados: Blob }[]; criado: number; gravado?: boolean; problema?: string }
type Contexto = { chave: 'contexto'; usuario: string; obras: { id: string; nome: string }[] }

const abrir = () => new Promise<IDBDatabase>((ok, falha) => {
  const r = indexedDB.open('obra-certa', 1)
  r.onupgradeneeded = () => { r.result.createObjectStore('fila', { keyPath: 'id' }); r.result.createObjectStore('meta', { keyPath: 'chave' }) }
  r.onsuccess = () => ok(r.result); r.onerror = () => falha(r.error); r.onblocked = () => falha(new Error('bloqueado'))
})
async function usar<T>(loja: 'fila' | 'meta', modo: IDBTransactionMode, fn: (l: IDBObjectStore) => IDBRequest<T>) {
  const db = await abrir()
  try {
    return await new Promise<T>((ok, falha) => {
      const t = db.transaction(loja, modo), r = fn(t.objectStore(loja))
      t.oncomplete = () => ok(r.result); t.onabort = t.onerror = () => falha(t.error)
    })
  } finally { db.close() }
}
export const guardar = (i: Item) => usar('fila', 'readwrite', (l) => l.put(i))
export const descartar = (id: string) => usar('fila', 'readwrite', (l) => l.delete(id))
export const pendentes = async (usuario: string) => (await usar<Item[]>('fila', 'readonly', (l) => l.getAll())).filter((i) => i.usuario === usuario).sort((a, b) => a.criado - b.criado)
export const guardarContexto = (c: Omit<Contexto, 'chave'>) => usar('meta', 'readwrite', (l) => l.put({ ...c, chave: 'contexto' }))
export const apagarContexto = () => usar('meta', 'readwrite', (l) => l.delete('contexto'))

export type Resultado = { tipo: 'ok'; aviso?: string } | { tipo: 'recusado'; erro: string } | { tipo: 'depois'; erro?: string; seguir?: boolean }
const falar = async (url: string, corpo: BodyInit, usuario: string) => {
  const r = await fetch(url, { method: 'POST', body: corpo, headers: { 'x-usuario': usuario }, signal: AbortSignal.timeout(60_000) })
  return { status: r.status, ok: r.ok, erro: r.ok ? '' : ((await r.json().catch(() => null))?.erro as string | undefined) ?? 'O servidor não respondeu direito.' }
}
/** 401, 429 e erro do servidor passam sozinhos; o resto precisa de alguém. */
const passa = (s: number) => s === 401 || s === 408 || s === 429 || s >= 500
/** Erro do servidor pode ser só deste registro: os outros da fila tentam assim mesmo. */
const depois = (r: { status: number; erro: string }): Resultado => ({ tipo: 'depois', erro: r.erro, seguir: r.status >= 500 })

/** Envia o registro e depois as fotos, anotando cada passo: se o sinal cair no meio, continua dali. */
export async function enviar(i: Item, anotar: (i: Item) => Promise<unknown>): Promise<Resultado> {
  try {
    if (!i.gravado) {
      const r = await falar('/api/diario', JSON.stringify({ ...i.campos, id: i.id, obra_id: i.obra_id }), i.usuario)
      if (!r.ok) return passa(r.status) ? depois(r) : { tipo: 'recusado', erro: r.erro }
      i.gravado = true
      await anotar(i)
    }
    let aviso: string | undefined
    while (i.fotos.length) {
      const f = i.fotos[0], r = await falar(`/api/fotos?diario=${i.id}&id=${f.id}`, f.dados, i.usuario)
      if (!r.ok && passa(r.status)) return depois(r)
      if (!r.ok) aviso = `O dia foi salvo, mas alguma foto não entrou: ${r.erro}`
      i.fotos = i.fotos.slice(1)
      await anotar(i)
    }
    return { tipo: 'ok', aviso }
  } catch { return { tipo: 'depois' } } // sem sinal
}

/** Uma aba por vez. Enviar em dobro não duplica, só gasta internet. */
export async function comTrava<T>(fn: () => Promise<T>): Promise<T> {
  return navigator.locks ? (await navigator.locks.request('fila-do-diario', fn)) as T : fn()
}
export const AO_MUDAR = 'fila-mudou'
export const avisarMudanca = () => window.dispatchEvent(new Event(AO_MUDAR))
