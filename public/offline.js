// Registro do diário sem internet. Grava na mesma fila de lib/fila.ts; quem envia é o sistema, quando abre com sinal.
(() => {
  const $ = (id) => document.getElementById(id), form = $('form')
  const abrir = () => new Promise((ok, falha) => {
    const r = indexedDB.open('obra-certa', 1)
    r.onupgradeneeded = () => { r.result.createObjectStore('fila', { keyPath: 'id' }); r.result.createObjectStore('meta', { keyPath: 'chave' }) }
    r.onsuccess = () => ok(r.result); r.onerror = () => falha(r.error)
  })
  const usar = async (loja, modo, fn) => {
    const db = await abrir()
    try {
      return await new Promise((ok, falha) => {
        const t = db.transaction(loja, modo), r = fn(t.objectStore(loja))
        t.oncomplete = () => ok(r.result); t.onabort = t.onerror = () => falha(t.error)
      })
    } finally { db.close() }
  }
  const dizer = (texto, erro) => { $('recado').textContent = texto; $('recado').className = erro ? 'erro' : ''; $('recado').scrollIntoView({ block: 'nearest' }) }
  const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
  const reduzir = async (arquivo) => {
    const img = await createImageBitmap(arquivo), f = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas')
    c.width = Math.round(img.width * f); c.height = Math.round(img.height * f)
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    return new Promise((ok, falha) => c.toBlob((b) => (b ? ok(b) : falha(new Error())), 'image/jpeg', 0.8))
  }
  let quem = null
  async function mostrar() {
    quem = await usar('meta', 'readonly', (l) => l.get('contexto'))
    const pode = !!quem && quem.obras.length > 0
    form.hidden = !pode; $('sem-conta').hidden = pode
    if (!pode) return
    const antes = form.obra_id.value, daPagina = (location.pathname.match(/^\/app\/obras\/([0-9a-f-]{36})/) || [])[1]
    form.obra_id.replaceChildren(...quem.obras.map((o) => new Option(o.nome, o.id)))
    const escolhida = antes || daPagina
    if (quem.obras.some((o) => o.id === escolhida)) form.obra_id.value = escolhida
    form.data.max = hoje(); if (!form.data.value) form.data.value = hoje()
    const n = (await usar('fila', 'readonly', (l) => l.getAll())).filter((i) => i.usuario === quem.usuario).length
    $('esperando').hidden = !n
    $('quantos').textContent = n === 1 ? '1 dia guardado, esperando internet.' : `${n} dias guardados, esperando internet.`
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const botao = $('salvar'); botao.disabled = true
    try {
      const arquivos = [...form.fotos.files]
      if (arquivos.length > 12) return dizer('Escolha até 12 fotos por dia.', true)
      const campos = {}
      for (const [k, v] of new FormData(form)) if (typeof v === 'string' && k !== 'obra_id') campos[k] = v
      const obra = quem.obras.find((o) => o.id === form.obra_id.value)
      const iguais = (await usar('fila', 'readonly', (l) => l.getAll())).some((i) => i.usuario === quem.usuario && i.obra_id === obra.id && i.campos.data === campos.data)
      if (iguais) return dizer('Você já guardou um registro dessa obra nessa data. Escolha outro dia.', true)
      const fotos = []
      for (const a of arquivos) {
        try { fotos.push({ id: crypto.randomUUID(), dados: await reduzir(a) }) } catch { return dizer(`Não deu para abrir a foto ${a.name}. Tire essa foto da lista.`, true) }
      }
      await usar('fila', 'readwrite', (l) => l.put({ id: crypto.randomUUID(), usuario: quem.usuario, obra_id: obra.id, obra: obra.nome, campos, fotos, criado: Date.now() }))
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {})
      form.reset(); await mostrar()
      dizer('Guardado neste aparelho. Abra o Obra Certa quando tiver internet e ele vai sozinho.')
    } catch { dizer('Não deu para guardar. O aparelho pode estar sem espaço.', true) } finally { botao.disabled = false }
  })
  // Só sai da página sozinho se não houver nada digitado.
  const voltar = () => { if (!form.atividades.value && !form.fotos.files.length) location.replace(/^\/offline/.test(location.pathname) ? '/app' : location.href) }
  window.addEventListener('online', voltar)
  $('tentar').addEventListener('click', () => {
    if ((form.atividades.value || form.fotos.files.length) && !confirm('O que você digitou ainda não foi guardado. Sair assim mesmo?')) return
    location.replace(/^\/offline/.test(location.pathname) ? '/app' : location.href)
  })
  mostrar().catch(() => { $('sem-conta').hidden = false })
})()
