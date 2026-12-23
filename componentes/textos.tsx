import Link from 'next/link'
import { responsavel, type Responsavel } from '@/lib/responsavel'

export const Contato = ({ r }: { r: Responsavel }) => r.contato.includes('@') && !r.contato.startsWith('[') ? <a href={`mailto:${r.contato}`}>{r.contato}</a> : <>{r.contato}</>
export const Quem = ({ r }: { r: Responsavel }) => <><strong>{r.nome}</strong>{r.documento && `, ${r.documento}`}</>

/** Links do rodapé. Somem enquanto não houver responsável preenchido. */
export const LinksTextos = () => responsavel() && <><Link href="/termos">Termos de uso</Link> · <Link href="/privacidade">Privacidade</Link></>
/** Frase do cadastro e do convite. Abre em outra aba para não perder o que já foi digitado. */
export const Aceite = ({ botao }: { botao: string }) => responsavel() && <small>Ao tocar em “{botao}”, você concorda com os <a href="/termos" target="_blank" rel="noopener">Termos de uso</a> e confirma que leu a <a href="/privacidade" target="_blank" rel="noopener">Política de privacidade</a>.</small>
