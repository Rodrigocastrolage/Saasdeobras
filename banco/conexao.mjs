import { rootCertificates } from 'node:tls'
import { parse } from 'pg-connection-string'

// Supabase Root 2021 CA (vale até 04/2031). O Supabase assina o próprio certificado, então ele não está na lista pública do Node.
// Origem: supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt (o mesmo do painel, em Database > Settings > SSL Configuration).
const SUPABASE = `
-----BEGIN CERTIFICATE-----
MIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL
BQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l
dyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh
c2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow
azELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5ldyBD
YXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug
Um9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW
QyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q
DmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2
GtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi
cvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4
O4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt
NaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX
uXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt
aUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU
tVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b
VW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6
jB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx
Cea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2
CMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P
o/bKiIz+Fq8=
-----END CERTIFICATE-----
`

const INVALIDA = 'DATABASE_URL inválida. Se a senha tem caracteres como # / ? @ %, troque por uma só com letras e números.'

/**
 * Opções de conexão do `pg`. Fora da própria máquina a conexão é sempre criptografada e o certificado é conferido:
 * sem isso, quem estivesse no caminho leria a senha do banco e os dados. O que o endereço disser sobre ssl é ignorado,
 * porque `sslmode=require` e `no-verify` aceitam servidor impostor. O endereço é lido uma vez só e não segue adiante:
 * o host conferido aqui é o host usado.
 * Nome sem ponto (localhost, serviço do Docker) é rede interna e segue sem TLS.
 * @param {string} endereco
 */
export function conexao(endereco) {
  let c
  try { c = URL.canParse(endereco) ? parse(endereco) : null } catch { c = null }
  // Senha com # / ? @ solta parte o endereço no lugar errado. O erro não repete o endereço, que iria com a senha para os registros.
  if (!c?.host || !c.user || /[@#]/.test(c.database ?? '') || endereco.includes('#')) throw new Error(INVALIDA)
  const interno = /^([a-z][\w-]*|127\.0\.0\.1|\[?::1\]?|\/.*)$/i.test(c.host)
  return {
    host: c.host, port: Number(c.port || 5432), user: c.user, password: c.password, database: c.database ?? undefined,
    ssl: interno ? false : { rejectUnauthorized: true, ca: [...rootCertificates, SUPABASE] },
  }
}
