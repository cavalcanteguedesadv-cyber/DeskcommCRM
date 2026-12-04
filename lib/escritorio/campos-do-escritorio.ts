/**
 * OS CAMPOS DO ATENDIMENTO DO ESCRITÓRIO — origem, campanha, follow-ups
 * manuais e proposta — guardados no `custom_fields` do NEGÓCIO.
 *
 * São chaves fora de `crm_pipelines.settings.fields`: a rota do negócio grava
 * chave não declarada como está (só julga as declaradas), e quem as lê é a
 * lateral do Inbox e o relatório de leads. Constantes compartilhadas, nunca
 * string solta, porque os dois lados leem as mesmas.
 */

export const CHAVE_ORIGEM = "origem";
export const CHAVE_CAMPANHA = "campanha";
export const CHAVE_AREA = "area";
/** `true` tira o negócio do relatório de leads (telefone nosso, parceiro, teste). */
export const CHAVE_FORA_DO_RELATORIO = "fora_do_relatorio";
export const CHAVE_FOLLOWUPS = "followups_enviados";
export const CHAVE_ULTIMO_FOLLOWUP = "ultimo_followup_em";
export const CHAVE_PROPOSTA = "proposta";

export const ORIGENS = [
  { value: "google_ads", label: "Google Ads" },
  { value: "google_organico", label: "Google orgânico / Perfil no Google" },
  { value: "instagram_anuncio", label: "Instagram anúncio (Meta Ads)" },
  { value: "instagram_organico", label: "Instagram orgânico" },
  { value: "indicacao", label: "Indicação" },
  { value: "cliente_antigo", label: "Cliente antigo" },
  { value: "site", label: "Site" },
  { value: "outros", label: "Outros" },
] as const;

/** A ÁREA DO CASO — o "tipo de lead" do relatório. */
export const AREAS = [
  { value: "criminal", label: "Criminal" },
  { value: "trabalhista", label: "Trabalhista" },
  { value: "bancario", label: "Bancário" },
  { value: "civel", label: "Cível" },
  { value: "familia", label: "Família" },
  { value: "consumidor", label: "Consumidor" },
  { value: "saude", label: "Saúde / plano de saúde" },
  { value: "previdenciario", label: "Previdenciário" },
  { value: "imobiliario", label: "Imobiliário" },
  { value: "outros", label: "Outros" },
] as const;

export const SEM_AREA = "Área não informada";

/** Tags que o escritório já usa nas conversas e que dizem a área. */
const AREA_PELA_TAG: Record<string, string> = {
  criminal: "criminal",
  trabalhista: "trabalhista",
  "bancário": "bancario",
  bancario: "bancario",
  "cível": "civel",
  civel: "civel",
  "família": "familia",
  familia: "familia",
  consumidor: "consumidor",
  "saúde": "saude",
  saude: "saude",
  "previdenciário": "previdenciario",
  previdenciario: "previdenciario",
};

/** A área gravada no negócio; sem ela, a que a etiqueta do negócio ou do contato diz. */
export function areaDoLead(
  custom: Record<string, unknown> | null | undefined,
  ...listasDeTags: Array<readonly string[] | null | undefined>
): string {
  const gravada = custom?.[CHAVE_AREA];
  if (typeof gravada === "string" && gravada.trim()) {
    return AREAS.find((a) => a.value === gravada)?.label ?? gravada;
  }
  for (const tags of listasDeTags) {
    for (const t of tags ?? []) {
      const v = AREA_PELA_TAG[t.trim().toLowerCase()];
      if (v) return AREAS.find((a) => a.value === v)!.label;
    }
  }
  return SEM_AREA;
}

export type ValorDeOrigem = (typeof ORIGENS)[number]["value"];

export const SEM_ORIGEM = "Sem origem informada";

export function rotuloDaOrigem(valor: unknown): string {
  if (typeof valor !== "string" || !valor.trim()) return SEM_ORIGEM;
  const achada = ORIGENS.find((o) => o.value === valor || o.label === valor);
  return achada ? achada.label : valor;
}

/**
 * A origem que o próprio sistema já sabe: o lead que chegou por anúncio da Meta
 * traz `source = meta_ads`. O resto (Google, indicação) só quem atende sabe.
 */
export function origemDeduzida(lead: { source?: string | null; tags?: string[] | null }): ValorDeOrigem | null {
  if (lead.source === "meta_ads") return "instagram_anuncio";
  if ((lead.tags ?? []).some((t) => t.toLowerCase() === "meta_ads")) return "instagram_anuncio";
  return null;
}

export interface PropostaDoNegocio {
  /** Honorários totais em centavos (espelhado em `value_cents` do negócio). */
  total_cents?: number | null;
  entrada_cents?: number | null;
  parcelas?: number | null;
  parcela_cents?: number | null;
  exito_percentual?: number | null;
  data?: string | null;
  observacoes?: string | null;
}

export function lerProposta(custom: Record<string, unknown> | null | undefined): PropostaDoNegocio {
  const bruto = custom?.[CHAVE_PROPOSTA];
  return bruto && typeof bruto === "object" && !Array.isArray(bruto) ? (bruto as PropostaDoNegocio) : {};
}

export function lerFollowupsEnviados(custom: Record<string, unknown> | null | undefined): number {
  const n = Number(custom?.[CHAVE_FOLLOWUPS] ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** "1º", "2º"… */
export function ordinal(n: number): string {
  return `${n}º`;
}

/** Texto em reais → centavos. Aceita "1.500", "1500,50", "R$ 2.000,00". */
export function reaisParaCentavos(texto: string): number | null {
  const limpo = texto.replace(/[^\d,.-]/g, "").trim();
  if (!limpo) return null;
  const normal = limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo.replace(/\.(?=\d{3}(\D|$))/g, "");
  const n = Number(normal);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

export function centavosParaReais(c: number | null | undefined): string {
  if (c === null || c === undefined) return "";
  return (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
