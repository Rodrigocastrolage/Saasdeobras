'use client'
import { useState } from 'react'
import { ganhaAcesso, type Papel } from '@/lib/permissoes'

export const SuaSenha = () => <label className="toda">Sua senha<input name="senha" type="password" autoComplete="current-password" required maxLength={200} /><small>Este perfil vê o dinheiro das obras, por isso pedimos a sua.</small></label>

/** Perfil (e acesso, quando a pessoa já existe). A senha só aparece se a escolha dá mais acesso do que a pessoa já tinha. */
export function PerfilAcesso({ perfis, atual, ativo }: { perfis: [Papel, string][]; atual: Papel; ativo?: boolean }) {
  const [papel, setPapel] = useState(atual), [acesso, setAcesso] = useState(ativo === false ? 'nao' : 'sim')
  return (
    <div className="campos">
      <label>Perfil<select name="papel" value={papel} onChange={(e) => setPapel(e.target.value as Papel)}>{perfis.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
      {ativo !== undefined && <label>Acesso<select name="ativo" value={acesso} onChange={(e) => setAcesso(e.target.value)}><option value="sim">Pode entrar</option><option value="nao">Bloqueado</option></select></label>}
      {ganhaAcesso({ papel, ativo: acesso === 'sim' }, ativo === undefined ? undefined : { papel: atual, ativo }) && <SuaSenha />}
    </div>
  )
}
