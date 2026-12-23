'use client'
import { useState } from 'react'

export const SuaSenha = () => <label className="toda">Sua senha<input name="senha" type="password" autoComplete="current-password" required maxLength={200} /><small>Administrador vê e baixa tudo, por isso pedimos a sua.</small></label>

/** Perfil (e acesso, quando a pessoa já existe). A senha só aparece se a escolha dá acesso de administrador a quem não tinha. */
export function PerfilAcesso({ perfis, atual, ativo }: { perfis: [string, string][]; atual: string; ativo?: boolean }) {
  const [papel, setPapel] = useState(atual), [acesso, setAcesso] = useState(ativo === false ? 'nao' : 'sim')
  const jaEra = ativo === true && atual === 'admin'
  return (
    <div className="campos">
      <label>Perfil<select name="papel" value={papel} onChange={(e) => setPapel(e.target.value)}>{perfis.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
      {ativo !== undefined && <label>Acesso<select name="ativo" value={acesso} onChange={(e) => setAcesso(e.target.value)}><option value="sim">Pode entrar</option><option value="nao">Bloqueado</option></select></label>}
      {papel === 'admin' && acesso === 'sim' && !jaEra && <SuaSenha />}
    </div>
  )
}
