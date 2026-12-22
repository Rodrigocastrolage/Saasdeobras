import type { Obra } from '@/lib/previsao'

const br = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n).replace('.', ','))

export const CamposObra = ({ obra }: { obra?: Obra }) => (
  <div className="campos">
    <label className="toda">Nome da obra<input name="nome" required maxLength={120} defaultValue={obra?.nome} placeholder="Casa da Rua das Flores" /></label>
    <label className="toda">Endereço<input name="endereco" maxLength={200} defaultValue={obra?.endereco} /></label>
    <label>Tipo
      <select name="tipo" defaultValue={obra?.tipo}>
        <option value="residencial">Residencial</option><option value="comercial">Comercial</option><option value="industrial">Industrial</option>
        <option value="reforma">Reforma</option><option value="infraestrutura">Infraestrutura</option>
      </select>
    </label>
    <label>Área (m²)<input name="area_m2" inputMode="decimal" defaultValue={br(obra?.area_m2)} /></label>
    <label>Orçamento (R$)<input name="orcamento" inputMode="decimal" required defaultValue={obra && br(obra.orcamento_centavos / 100)} placeholder="380.000" /></label>
    <label>Início<input name="inicio" type="date" required defaultValue={obra?.inicio} /></label>
    <label>Entrega combinada<input name="fim_previsto" type="date" required defaultValue={obra?.fim_previsto} /></label>
  </div>
)
