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

/* ─────────────── A LISTA DE CAMPANHAS (dez/2026) ───────────────
 * A campanha era texto livre e a mesma origem aparecia escrita de jeitos
 * diferentes ("Instagram Orgânico", "instagram organico"), o que partia o
 * relatório em duas linhas. Agora a lateral oferece uma lista: as campanhas já
 * usadas nos negócios (as antigas entram sozinhas) e um "adicionar" para a
 * campanha nova, que passa a aparecer para todos assim que é gravada.
 */

/** A forma de comparar: sem acento, sem caixa, espaços únicos. */
export function chaveDaCampanha(valor: unknown): string {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * As campanhas distintas, cada uma na grafia mais usada (empate: a primeira
 * vista), em ordem alfabética. Vazias ficam de fora.
 */
export function campanhasDistintas(valores: Iterable<unknown>): string[] {
  const contagem = new Map<string, Map<string, number>>();
  for (const v of valores) {
    const texto = String(v ?? "").replace(/\s+/g, " ").trim();
    const chave = chaveDaCampanha(texto);
    if (!chave) continue;
    const grafias = contagem.get(chave) ?? new Map<string, number>();
    grafias.set(texto, (grafias.get(texto) ?? 0) + 1);
    contagem.set(chave, grafias);
  }
  const escolhidas = [...contagem.values()].map((grafias) => {
    let melhor = "";
    let max = 0;
    for (const [g, n] of grafias) if (n > max) [melhor, max] = [g, n];
    return melhor;
  });
  return escolhidas.sort((a, b) => a.localeCompare(b, "pt-BR"));
}

/* ─────────────── O LEAD QUE VOLTA (dez/2026) ───────────────
 * Negócio encerrado cujo contato volta a escrever não vira card novo: o mesmo
 * card volta ao funil (perdido) ou recebe o aviso de retorno (cliente que já
 * fechou). Quando o retorno é em outro mês, o card ganha a etiqueta abaixo.
 */
export const CHAVE_RETORNO = "retorno";
export const TAG_LEAD_DE_OUTRO_MES = "Lead de outro mês";

export interface RetornoDoLead {
  /** Quando o contato voltou a escrever (ISO). */
  em: string;
  /** Quando o negócio nasceu (ISO): o mês do primeiro contato. */
  primeiro_contato_em: string | null;
  /** Como o negócio estava quando o contato voltou. */
  estava: "won" | "lost";
  /** Quantas vezes o contato já voltou. */
  vezes: number;
}

export function lerRetorno(custom: Record<string, unknown> | null | undefined): RetornoDoLead | null {
  const bruto = custom?.[CHAVE_RETORNO];
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return null;
  const r = bruto as Partial<RetornoDoLead>;
  return typeof r.em === "string" ? (r as RetornoDoLead) : null;
}

/** "AAAA-MM" em Brasília (UTC-3 o ano inteiro). */
export function mesEmBrasilia(iso: string | null | undefined): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  return new Date(t - 3 * 3600_000).toISOString().slice(0, 7);
}

/** O retorno aconteceu num mês diferente do primeiro contato? */
export function retornoDeOutroMes(r: Pick<RetornoDoLead, "em" | "primeiro_contato_em"> | null): boolean {
  if (!r?.primeiro_contato_em) return false;
  const a = mesEmBrasilia(r.primeiro_contato_em);
  const b = mesEmBrasilia(r.em);
  return a !== "" && b !== "" && a !== b;
}

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** "nov/2026" */
export function mesCurto(iso: string | null | undefined): string {
  const m = mesEmBrasilia(iso);
  if (!m) return "";
  return `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(0, 4)}`;
}
