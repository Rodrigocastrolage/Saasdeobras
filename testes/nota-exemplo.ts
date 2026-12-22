/** NF-e fictícia: 30 milheiros de tijolo a R$ 2.000 e cimento com frete, desconto, IPI e ST. */
export function nfe({ numero = 1234, milheiros = 30, tijolo = 60000, data = '2026-01-10', extra = '', total = 0, cnpj = '11222333000181' } = {}) {
  const base = `352601${cnpj}55001${String(numero).padStart(9, '0')}1123456780`.slice(0, 43)
  let soma = 0
  for (let i = 42, p = 2; i >= 0; i--, p = p === 9 ? 2 : p + 1) soma += Number(base[i]) * p
  const dv = 11 - (soma % 11), chave = base + (dv > 9 ? 0 : dv)
  return `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe${chave}" versao="4.00">
<ide><nNF>${numero}</nNF><dhEmi>${data}T08:30:00-03:00</dhEmi><finNFe>1</finNFe><tpAmb>1</tpAmb></ide>
<emit><CNPJ>${cnpj}</CNPJ><xNome>OLARIA BOA VISTA LTDA</xNome><xFant>Olaria &amp; Cia</xFant></emit>
<det nItem="1"><prod><xProd>TIJ CER 8F 9X19X19</xProd><uCom>MIL</uCom><qCom>${milheiros}.0000</qCom><vProd>${tijolo}.00</vProd><indTot>1</indTot></prod><imposto><ICMS><ICMS00><vICMS>99.00</vICMS></ICMS00></ICMS></imposto></det>
<det nItem="2"><prod><xProd>CIMENTO CP II 50KG</xProd><uCom>SC</uCom><qCom>100</qCom><vProd>4250.00</vProd><vDesc>50.00</vDesc><vFrete>80.00</vFrete><indTot>1</indTot></prod><imposto><ICMS><ICMS10><vICMSST>10.00</vICMSST></ICMS10></ICMS><IPI><IPITrib><vIPI>5.50</vIPI></IPITrib></IPI></imposto></det>
${extra}<total><ICMSTot><vNF>${(total || tijolo + 4295.5).toFixed(2)}</vNF></ICMSTot></total></infNFe></NFe>
<protNFe><infProt><chNFe>${chave}</chNFe></infProt></protNFe></nfeProc>`
}
