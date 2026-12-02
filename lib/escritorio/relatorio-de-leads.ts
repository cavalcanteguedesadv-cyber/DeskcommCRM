/**
 * O RELATÓRIO DE LEADS DO PERÍODO (quinzenal ou mensal) do escritório.
 *
 * Puro: recebe as linhas já lidas e devolve os números. A régua de cada número
 * está escrita no próprio campo, porque relatório que não diz o que contou é
 * relatório que ninguém consegue conferir:
 *
 *  - ENTRARAM: negócios CRIADOS no período (pela data de criação do card).
 *  - FECHARAM / NÃO FECHARAM: desses que entraram, a situação ATUAL.
 *  - CONTRATOS NO PERÍODO: negócios GANHOS com data de fechamento no período,
 *    tenham entrado quando for (o que entrou em outubro e fechou em novembro
 *    conta em novembro).
 *  - FORA DA CONTA: contatos do próprio escritório e parceiros, marcados com
 *    as etiquetas de `TAGS_FORA_DO_RELATORIO` (no contato ou no negócio).
 */
import { CHAVE_CAMPANHA, CHAVE_ORIGEM, SEM_ORIGEM, origemDeduzida, rotuloDaOrigem } from "./campos-do-escritorio";
import { ufPeloTelefone } from "./uf-pelo-ddd";

/** Etiquetas de contato que tiram o lead da conta (telefones nossos, parceiros). */
export const TAGS_FORA_DO_RELATORIO = [
  "operacional",
  "operação",
  "operacao",
  "parceiro",
  "parceiros",
  "parceria",
  "interno",
  "equipe",
] as const;

export interface LinhaDoRelatorio {
  id: string;
  title: string;
  status: string;
  stage_id: string;
  value_cents: number | null;
  lost_reason: string | null;
  source: string | null;
  tags: string[] | null;
  custom_fields: Record<string, unknown> | null;
  created_at: string;
  closed_at: string | null;
  contato: { name: string | null; phone_number: string | null; tags: string[] | null } | null;
}

export interface Contagem {
  chave: string;
  total: number;
  fechou: number;
  nao_fechou: number;
  em_aberto: number;
  valor_fechado_cents: number;
}

export interface RelatorioDeLeads {
  periodo: { inicio: string; fim: string };
  entraram: number;
  fechou: number;
  nao_fechou: number;
  em_aberto: number;
  /** fechou ÷ entraram, em %, uma casa. */
  conversao: number;
  contratos_no_periodo: number;
  valor_contratos_no_periodo_cents: number;
  fora_da_conta: number;
  sem_origem: number;
  por_origem: Contagem[];
  por_campanha: Contagem[];
  por_uf: Contagem[];
  por_etapa: Array<{ chave: string; total: number }>;
  motivos_de_perda: Array<{ chave: string; total: number }>;
  linhas: Array<{
    data: string;
    nome: string;
    telefone: string;
    uf: string;
    origem: string;
    campanha: string;
    etapa: string;
    situacao: string;
    motivo: string;
    valor_cents: number | null;
  }>;
}

export function foraDaConta(tagsDoContato: readonly string[] | null | undefined): boolean {
  const fora = new Set<string>(TAGS_FORA_DO_RELATORIO);
  return (tagsDoContato ?? []).some((t) => fora.has(t.trim().toLowerCase()));
}

const SITUACAO: Record<string, string> = { open: "Em aberto", won: "Fechou", lost: "Não fechou" };

function origemDaLinha(l: LinhaDoRelatorio): string {
  const gravada = l.custom_fields?.[CHAVE_ORIGEM];
  if (typeof gravada === "string" && gravada.trim()) return rotuloDaOrigem(gravada);
  const deduzida = origemDeduzida(l);
  return deduzida ? rotuloDaOrigem(deduzida) : SEM_ORIGEM;
}

function somar(mapa: Map<string, Contagem>, chave: string, l: LinhaDoRelatorio) {
  const c = mapa.get(chave) ?? { chave, total: 0, fechou: 0, nao_fechou: 0, em_aberto: 0, valor_fechado_cents: 0 };
  c.total += 1;
  if (l.status === "won") {
    c.fechou += 1;
    c.valor_fechado_cents += l.value_cents ?? 0;
  } else if (l.status === "lost") c.nao_fechou += 1;
  else c.em_aberto += 1;
  mapa.set(chave, c);
}

const ordenar = <T extends { total: number; chave: string }>(m: Iterable<T>) =>
  [...m].sort((a, b) => b.total - a.total || a.chave.localeCompare(b.chave, "pt-BR"));

/**
 * @param criados   negócios criados no período (já filtrados pela data)
 * @param ganhosNoPeriodo negócios ganhos com `closed_at` no período
 * @param etapas    id → nome da etapa
 */
export function montarRelatorio(
  periodo: { inicio: string; fim: string },
  criados: readonly LinhaDoRelatorio[],
  ganhosNoPeriodo: readonly LinhaDoRelatorio[],
  etapas: Record<string, string>,
): RelatorioDeLeads {
  const contam = criados.filter((l) => !foraDaConta(l.contato?.tags) && !foraDaConta(l.tags));
  const fora = criados.length - contam.length;

  const porOrigem = new Map<string, Contagem>();
  const porCampanha = new Map<string, Contagem>();
  const porUf = new Map<string, Contagem>();
  const porEtapa = new Map<string, { chave: string; total: number }>();
  const motivos = new Map<string, { chave: string; total: number }>();

  for (const l of contam) {
    const origem = origemDaLinha(l);
    somar(porOrigem, origem, l);
    const campanha = String(l.custom_fields?.[CHAVE_CAMPANHA] ?? "").trim();
    somar(porCampanha, campanha ? `${origem} · ${campanha}` : `${origem} · (sem campanha)`, l);
    somar(porUf, ufPeloTelefone(l.contato?.phone_number), l);
    const etapa = etapas[l.stage_id] ?? "Etapa removida";
    porEtapa.set(etapa, { chave: etapa, total: (porEtapa.get(etapa)?.total ?? 0) + 1 });
    if (l.status === "lost") {
      const motivo = (l.lost_reason ?? "").trim() || "Sem motivo";
      motivos.set(motivo, { chave: motivo, total: (motivos.get(motivo)?.total ?? 0) + 1 });
    }
  }

  const fechou = contam.filter((l) => l.status === "won").length;
  const naoFechou = contam.filter((l) => l.status === "lost").length;
  const ganhosQueContam = ganhosNoPeriodo.filter((l) => !foraDaConta(l.contato?.tags) && !foraDaConta(l.tags));

  return {
    periodo,
    entraram: contam.length,
    fechou,
    nao_fechou: naoFechou,
    em_aberto: contam.length - fechou - naoFechou,
    conversao: contam.length ? Math.round((fechou / contam.length) * 1000) / 10 : 0,
    contratos_no_periodo: ganhosQueContam.length,
    valor_contratos_no_periodo_cents: ganhosQueContam.reduce((s, l) => s + (l.value_cents ?? 0), 0),
    fora_da_conta: fora,
    sem_origem: porOrigem.get(SEM_ORIGEM)?.total ?? 0,
    por_origem: ordenar(porOrigem.values()),
    por_campanha: ordenar(porCampanha.values()),
    por_uf: ordenar(porUf.values()),
    por_etapa: ordenar(porEtapa.values()),
    motivos_de_perda: ordenar(motivos.values()),
    linhas: [...contam]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((l) => ({
        data: l.created_at,
        nome: l.contato?.name || l.title,
        telefone: l.contato?.phone_number ?? "",
        uf: ufPeloTelefone(l.contato?.phone_number),
        origem: origemDaLinha(l),
        campanha: String(l.custom_fields?.[CHAVE_CAMPANHA] ?? ""),
        etapa: etapas[l.stage_id] ?? "",
        situacao: SITUACAO[l.status] ?? l.status,
        motivo: l.status === "lost" ? (l.lost_reason ?? "") : "",
        valor_cents: l.value_cents,
      })),
  };
}

/** As quinzenas e meses que a tela oferece, no fuso do escritório. */
export function periodosProntos(hoje: Date): Array<{ id: string; rotulo: string; inicio: string; fim: string }> {
  const y = hoje.getFullYear();
  const m = hoje.getMonth();
  const d = hoje.getDate();
  const iso = (ano: number, mes: number, dia: number) => {
    const dt = new Date(ano, mes, dia);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  };
  const ultimoDia = (ano: number, mes: number) => new Date(ano, mes + 1, 0).getDate();
  const primeiraQuinzena = d <= 15;
  const quinzenaAtual = primeiraQuinzena
    ? { inicio: iso(y, m, 1), fim: iso(y, m, 15) }
    : { inicio: iso(y, m, 16), fim: iso(y, m, ultimoDia(y, m)) };
  const quinzenaAnterior = primeiraQuinzena
    ? { inicio: iso(y, m - 1, 16), fim: iso(y, m - 1, ultimoDia(y, m - 1)) }
    : { inicio: iso(y, m, 1), fim: iso(y, m, 15) };
  return [
    { id: "quinzena-atual", rotulo: "Quinzena atual", ...quinzenaAtual },
    { id: "quinzena-anterior", rotulo: "Quinzena anterior", ...quinzenaAnterior },
    { id: "mes-atual", rotulo: "Mês atual", inicio: iso(y, m, 1), fim: iso(y, m, ultimoDia(y, m)) },
    { id: "mes-anterior", rotulo: "Mês anterior", inicio: iso(y, m - 1, 1), fim: iso(y, m - 1, ultimoDia(y, m - 1)) },
  ];
}

/** CSV que o Excel em português abre direto (separador `;` e BOM). */
export function relatorioEmCsv(r: RelatorioDeLeads): string {
  const esc = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const cab = ["Data", "Nome", "Telefone", "UF", "Origem", "Campanha / indicação", "Etapa", "Situação", "Motivo da perda", "Valor (R$)"];
  const linhas = r.linhas.map((l) =>
    [
      l.data.slice(0, 10).split("-").reverse().join("/"),
      l.nome,
      l.telefone,
      l.uf,
      l.origem,
      l.campanha,
      l.etapa,
      l.situacao,
      l.motivo,
      l.valor_cents != null ? (l.valor_cents / 100).toFixed(2).replace(".", ",") : "",
    ]
      .map((v) => esc(String(v)))
      .join(";"),
  );
  return "﻿" + [cab.join(";"), ...linhas].join("\r\n");
}
