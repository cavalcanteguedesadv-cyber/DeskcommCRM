/**
 * A UF do lead pelo DDD do telefone (números do Brasil, +55).
 *
 * Tabela da numeração da Anatel: cada DDD pertence a uma única UF. Número sem
 * +55, curto demais, ou contato do WhatsApp que esconde o número (LID) cai em
 * "Não identificado" — melhor um balde honesto do que um estado inventado.
 */

const UF_DO_DDD: Record<string, string> = {
  "11": "SP", "12": "SP", "13": "SP", "14": "SP", "15": "SP", "16": "SP", "17": "SP", "18": "SP", "19": "SP",
  "21": "RJ", "22": "RJ", "24": "RJ",
  "27": "ES", "28": "ES",
  "31": "MG", "32": "MG", "33": "MG", "34": "MG", "35": "MG", "37": "MG", "38": "MG",
  "41": "PR", "42": "PR", "43": "PR", "44": "PR", "45": "PR", "46": "PR",
  "47": "SC", "48": "SC", "49": "SC",
  "51": "RS", "53": "RS", "54": "RS", "55": "RS",
  "61": "DF",
  "62": "GO", "64": "GO",
  "63": "TO",
  "65": "MT", "66": "MT",
  "67": "MS",
  "68": "AC",
  "69": "RO",
  "71": "BA", "73": "BA", "74": "BA", "75": "BA", "77": "BA",
  "79": "SE",
  "81": "PE", "87": "PE",
  "82": "AL",
  "83": "PB",
  "84": "RN",
  "85": "CE", "88": "CE",
  "86": "PI", "89": "PI",
  "91": "PA", "93": "PA", "94": "PA",
  "92": "AM", "97": "AM",
  "95": "RR",
  "96": "AP",
  "98": "MA", "99": "MA",
};

export const UF_NAO_IDENTIFICADA = "Não identificado";

export function dddDoTelefone(telefone: string | null | undefined): string | null {
  const digitos = (telefone ?? "").replace(/\D/g, "");
  if (!digitos.startsWith("55") || digitos.length < 12 || digitos.length > 13) return null;
  return digitos.slice(2, 4);
}

export function ufPeloTelefone(telefone: string | null | undefined): string {
  const ddd = dddDoTelefone(telefone);
  return (ddd && UF_DO_DDD[ddd]) || UF_NAO_IDENTIFICADA;
}
