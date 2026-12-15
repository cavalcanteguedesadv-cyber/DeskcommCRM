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
 *  - TIRADOS À MÃO: negócio com `fora_do_relatorio = true` (botão "Tirar" da
 *    tela). Vem na lista marcado como `excluido`, para poder voltar, e nunca
 *    entra na conta.
 *
 * Os FILTROS da tela (origem, estado, área, situação) cortam as LINHAS e a
 * conta é refeita por `agregar` — a mesma função que o servidor usa, para o
 * número filtrado e o cheio nunca divergirem de régua.
 */
import {
  CHAVE_AREA,
  CHAVE_CAMPANHA,
  campanhasDistintas,
  chaveDaCampanha,
  CHAVE_FORA_DO_RELATORIO,
  CHAVE_ORIGEM,
  SEM_ORIGEM,
  areaDoLead,
  origemDeduzida,
  rotuloDaOrigem,
} from "./campos-do-escritorio";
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
  /** O contato do negócio: liga os negócios repetidos do mesmo cliente. */
  contact_id?: string | null;
  contato: { name: string | null; phone_number: string | null; tags: string[] | null } | null;
}

/** Outro negócio do mesmo contato, só o que serve para herdar. */
export interface NegocioDoMesmoContato {
  id: string;
  contact_id: string | null;
  custom_fields: Record<string, unknown> | null;
  updated_at: string | null;
}

const CHAVES_HERDAVEIS = [CHAVE_ORIGEM, CHAVE_CAMPANHA, CHAVE_AREA] as const;

const preenchido = (v: unknown) => typeof v === "string" && v.trim() !== "";

/** As linhas cujo negócio está sem origem, campanha ou área: as que podem herdar. */
export function faltaCampoHerdavel(l: Pick<LinhaDoRelatorio, "custom_fields">): boolean {
  return CHAVES_HERDAVEIS.some((k) => !preenchido(l.custom_fields?.[k]));
}

/**
 * O MESMO CLIENTE COM MAIS DE UM NEGÓCIO (dez/2026).
 *
 * A lateral do Inbox grava origem, campanha e área no negócio que ela mostra
 * (o aberto, ou o escolhido). Quando o contato tem dois ou três negócios (os
 * repetidos de antes da regra do lead que volta, ou um "Novo negócio"), o
 * preenchimento ia para um e o relatório seguia contando o outro como "Sem
 * origem". Aqui o negócio vazio herda o que outro negócio do mesmo contato já
 * tem, do mais recente para o mais antigo. O que está gravado no próprio
 * negócio sempre vence.
 */
export function herdarDoMesmoContato<T extends LinhaDoRelatorio>(
  linhas: readonly T[],
  outros: readonly NegocioDoMesmoContato[],
): T[] {
  const porContato = new Map<string, NegocioDoMesmoContato[]>();
  for (const o of outros) {
    if (!o.contact_id) continue;
    const lista = porContato.get(o.contact_id) ?? [];
    lista.push(o);
    porContato.set(o.contact_id, lista);
  }
  for (const lista of porContato.values()) lista.sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""));

  return linhas.map((l) => {
    if (!l.contact_id || !faltaCampoHerdavel(l)) return l;
    const irmaos = (porContato.get(l.contact_id) ?? []).filter((o) => o.id !== l.id);
    if (irmaos.length === 0) return l;
    const campos: Record<string, unknown> = { ...(l.custom_fields ?? {}) };
    let mudou = false;
    for (const k of CHAVES_HERDAVEIS) {
      if (preenchido(campos[k])) continue;
      const doador = irmaos.find((o) => preenchido(o.custom_fields?.[k]));
      if (doador) {
        campos[k] = doador.custom_fields![k];
        mudou = true;
      }
    }
    return mudou ? { ...l, custom_fields: campos } : l;
  });
}

/** Uma linha já traduzida para o relatório (o que a tela filtra e a planilha leva). */
export interface LinhaPronta {
  /** id do negócio, para tirar ou devolver ao relatório. */
  id: string;
  /** Tirado do relatório à mão: aparece só com "mostrar tirados". */
  excluido: boolean;
  data: string;
  nome: string;
  telefone: string;
  uf: string;
  origem: string;
  campanha: string;
  area: string;
  etapa: string;
  /** open | won | lost */
  status: string;
  situacao: string;
  motivo: string;
  valor_cents: number | null;
}

export interface Contagem {
  chave: string;
  total: number;
  fechou: number;
  nao_fechou: number;
  em_aberto: number;
  valor_fechado_cents: number;
}

export interface Agregado {
  entraram: number;
  fechou: number;
  nao_fechou: number;
  em_aberto: number;
  /** fechou ÷ entraram, em %, uma casa. */
  conversao: number;
  contratos_no_periodo: number;
  valor_contratos_no_periodo_cents: number;
  sem_origem: number;
  por_origem: Contagem[];
  por_campanha: Contagem[];
  por_uf: Contagem[];
  por_area: Contagem[];
  por_etapa: Array<{ chave: string; total: number }>;
  por_dia: Array<{ chave: string; total: number }>;
  motivos_de_perda: Array<{ chave: string; total: number }>;
}

export interface RelatorioDeLeads extends Agregado {
  periodo: { inicio: string; fim: string };
  fora_da_conta: number;
  linhas: LinhaPronta[];
  /** Os ganhos com fechamento no período (para os contratos obedecerem ao filtro). */
  ganhos: LinhaPronta[];
}

export interface FiltrosDoRelatorio {
  origem?: string;
  /** Campanha exata; `SEM_CAMPANHA` para as sem campanha. */
  campanha?: string;
  uf?: string;
  area?: string;
  status?: string;
}

export const SEM_CAMPANHA = "(sem campanha)";

export function foraDaConta(tagsDoContato: readonly string[] | null | undefined): boolean {
  const fora = new Set<string>(TAGS_FORA_DO_RELATORIO);
  return (tagsDoContato ?? []).some((t) => fora.has(t.trim().toLowerCase()));
}

export const SITUACAO: Record<string, string> = { open: "Em aberto", won: "Fechou", lost: "Não fechou" };

function origemDaLinha(l: LinhaDoRelatorio): string {
  const gravada = l.custom_fields?.[CHAVE_ORIGEM];
  if (typeof gravada === "string" && gravada.trim()) return rotuloDaOrigem(gravada);
  const deduzida = origemDeduzida(l);
  return deduzida ? rotuloDaOrigem(deduzida) : SEM_ORIGEM;
}

function preparar(l: LinhaDoRelatorio, etapas: Record<string, string>): LinhaPronta {
  return {
    id: l.id,
    excluido: l.custom_fields?.[CHAVE_FORA_DO_RELATORIO] === true,
    data: l.created_at,
    nome: l.contato?.name || l.title,
    telefone: l.contato?.phone_number ?? "",
    uf: ufPeloTelefone(l.contato?.phone_number),
    origem: origemDaLinha(l),
    campanha: String(l.custom_fields?.[CHAVE_CAMPANHA] ?? "").trim(),
    area: areaDoLead(l.custom_fields, l.tags, l.contato?.tags),
    etapa: etapas[l.stage_id] ?? "Etapa removida",
    status: l.status,
    situacao: SITUACAO[l.status] ?? l.status,
    motivo: l.status === "lost" ? (l.lost_reason ?? "").trim() || "Sem motivo" : "",
    valor_cents: l.value_cents,
  };
}

function somar(mapa: Map<string, Contagem>, chave: string, l: LinhaPronta) {
  const c = mapa.get(chave) ?? { chave, total: 0, fechou: 0, nao_fechou: 0, em_aberto: 0, valor_fechado_cents: 0 };
  c.total += 1;
  if (l.status === "won") {
    c.fechou += 1;
    c.valor_fechado_cents += l.valor_cents ?? 0;
  } else if (l.status === "lost") c.nao_fechou += 1;
  else c.em_aberto += 1;
  mapa.set(chave, c);
}

function contar(mapa: Map<string, { chave: string; total: number }>, chave: string) {
  mapa.set(chave, { chave, total: (mapa.get(chave)?.total ?? 0) + 1 });
}

const ordenar = <T extends { total: number; chave: string }>(m: Iterable<T>) =>
  [...m].sort((a, b) => b.total - a.total || a.chave.localeCompare(b.chave, "pt-BR"));

/** A data (AAAA-MM-DD) em Brasília, UTC-3 o ano inteiro. */
export function diaEmBrasilia(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return iso.slice(0, 10);
  return new Date(t - 3 * 3600_000).toISOString().slice(0, 10);
}

/** Os números a partir das linhas já prontas (e já filtradas, se for o caso). */
export function agregar(linhas: readonly LinhaPronta[], ganhos: readonly LinhaPronta[]): Agregado {
  const porOrigem = new Map<string, Contagem>();
  const porCampanha = new Map<string, Contagem>();
  const porUf = new Map<string, Contagem>();
  const porArea = new Map<string, Contagem>();
  const porEtapa = new Map<string, { chave: string; total: number }>();
  const porDia = new Map<string, { chave: string; total: number }>();
  const motivos = new Map<string, { chave: string; total: number }>();

  // A mesma campanha escrita de jeitos diferentes (acento, maiúscula) conta
  // numa linha só, na grafia mais usada.
  const grafia = new Map(campanhasDistintas(linhas.map((l) => l.campanha)).map((c) => [chaveDaCampanha(c), c]));
  for (const l of linhas) {
    somar(porOrigem, l.origem, l);
    const campanha = grafia.get(chaveDaCampanha(l.campanha)) ?? l.campanha;
    somar(porCampanha, campanha ? `${l.origem} · ${campanha}` : `${l.origem} · ${SEM_CAMPANHA}`, l);
    somar(porUf, l.uf, l);
    somar(porArea, l.area, l);
    contar(porEtapa, l.etapa);
    contar(porDia, diaEmBrasilia(l.data));
    if (l.status === "lost") contar(motivos, l.motivo || "Sem motivo");
  }

  const fechou = linhas.filter((l) => l.status === "won").length;
  const naoFechou = linhas.filter((l) => l.status === "lost").length;
  return {
    entraram: linhas.length,
    fechou,
    nao_fechou: naoFechou,
    em_aberto: linhas.length - fechou - naoFechou,
    conversao: linhas.length ? Math.round((fechou / linhas.length) * 1000) / 10 : 0,
    contratos_no_periodo: ganhos.length,
    valor_contratos_no_periodo_cents: ganhos.reduce((s, l) => s + (l.valor_cents ?? 0), 0),
    sem_origem: porOrigem.get(SEM_ORIGEM)?.total ?? 0,
    por_origem: ordenar(porOrigem.values()),
    por_campanha: ordenar(porCampanha.values()),
    por_uf: ordenar(porUf.values()),
    por_area: ordenar(porArea.values()),
    por_etapa: ordenar(porEtapa.values()),
    por_dia: [...porDia.values()].sort((a, b) => a.chave.localeCompare(b.chave)),
    motivos_de_perda: ordenar(motivos.values()),
  };
}

/** As campanhas que aparecem nas linhas (para o filtro), sem repetir. */
export function campanhasDas(linhas: readonly LinhaPronta[]): string[] {
  const todas = new Set(linhas.filter((l) => !l.excluido).map((l) => l.campanha || SEM_CAMPANHA));
  return [...todas].sort((a, b) => (a === SEM_CAMPANHA ? 1 : b === SEM_CAMPANHA ? -1 : a.localeCompare(b, "pt-BR")));
}

/** Corta as linhas pelos filtros. As tiradas à mão saem sempre da CONTA; `comTiradas` as devolve só para a lista. */
export function filtrarLinhas(
  linhas: readonly LinhaPronta[],
  f: FiltrosDoRelatorio,
  comTiradas = false,
): LinhaPronta[] {
  return linhas.filter(
    (l) =>
      (comTiradas || !l.excluido) &&
      (!f.origem || l.origem === f.origem) &&
      (!f.campanha || (l.campanha || SEM_CAMPANHA) === f.campanha) &&
      (!f.uf || l.uf === f.uf) &&
      (!f.area || l.area === f.area) &&
      (!f.status || l.status === f.status),
  );
}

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
  const conta = (l: LinhaDoRelatorio) => !foraDaConta(l.contato?.tags) && !foraDaConta(l.tags);
  const contam = criados.filter(conta);
  const linhas = [...contam]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((l) => preparar(l, etapas));
  const ganhos = ganhosNoPeriodo.filter(conta).map((l) => preparar(l, etapas));
  return {
    periodo,
    fora_da_conta: criados.length - contam.length,
    linhas,
    ganhos,
    ...agregar(
      linhas.filter((l) => !l.excluido),
      ganhos.filter((l) => !l.excluido),
    ),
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

const dataBr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/** "+5561999990000" → "(61) 99999-0000"; o que não for celular/fixo do Brasil fica como veio. */
export function telefoneBr(numero: string | null | undefined): string {
  const d = String(numero ?? "").replace(/\D/g, "");
  const nacional = d.length >= 12 && d.startsWith("55") ? d.slice(2) : d;
  if (nacional.length === 11) return `(${nacional.slice(0, 2)}) ${nacional.slice(2, 7)}-${nacional.slice(7)}`;
  if (nacional.length === 10) return `(${nacional.slice(0, 2)}) ${nacional.slice(2, 6)}-${nacional.slice(6)}`;
  return String(numero ?? "");
}

/** CSV que o Excel em português abre direto (separador `;` e BOM). */
export function relatorioEmCsv(linhas: readonly LinhaPronta[], semDadosPessoais = false): string {
  const esc = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const cab = [
    "Data",
    ...(semDadosPessoais ? ["Lead"] : ["Nome", "Telefone"]),
    "UF", "Origem", "Campanha / indicação", "Área", "Etapa", "Situação", "Motivo da perda", "Valor (R$)",
  ];
  const corpo = linhas.map((l, i) =>
    [
      dataBr(diaEmBrasilia(l.data)),
      ...(semDadosPessoais ? [`Lead ${i + 1}`] : [l.nome, telefoneBr(l.telefone)]),
      l.uf,
      l.origem,
      l.campanha,
      l.area,
      l.etapa,
      l.situacao,
      l.motivo,
      l.valor_cents != null ? (l.valor_cents / 100).toFixed(2).replace(".", ",") : "",
    ]
      .map((v) => esc(String(v)))
      .join(";"),
  );
  return "﻿" + [cab.join(";"), ...corpo].join("\r\n");
}

const html = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * O relatório como PÁGINA DE IMPRESSÃO (A4): a tela abre numa janela nova e
 * o navegador salva como PDF. Sem biblioteca de PDF: o arquivo sai com texto
 * pesquisável e nada novo a instalar no servidor.
 */
export function relatorioEmHtml(
  a: Agregado,
  periodo: { inicio: string; fim: string },
  filtros: FiltrosDoRelatorio,
  linhas: readonly LinhaPronta[],
  escritorio: string,
  /** Versão para a agência: sem nome e telefone de ninguém (LGPD: a agência mede campanha, não precisa saber quem é o cliente). */
  semDadosPessoais = false,
): string {
  const filtrosTexto = [
    filtros.origem && `Origem: ${filtros.origem}`,
    filtros.campanha && `Campanha: ${filtros.campanha}`,
    filtros.uf && `Estado: ${filtros.uf}`,
    filtros.area && `Área: ${filtros.area}`,
    filtros.status && `Situação: ${SITUACAO[filtros.status] ?? filtros.status}`,
  ].filter(Boolean) as string[];

  const pct = (n: number, base: number) => (base ? Math.round((n / base) * 100) : 0);

  const tabela = (titulo: string, itens: Contagem[]) => `
    <h2>${html(titulo)}</h2>
    <table><thead><tr><th></th><th class="n">Leads</th><th class="n">%</th><th class="n">Fecharam</th><th class="n">Não</th><th class="n">Conv.</th></tr></thead><tbody>
    ${
      itens
        .map(
          (c) => `<tr><td>${html(c.chave)}<div class="barra"><span style="width:${pct(c.total, a.entraram)}%"></span></div></td>
        <td class="n">${c.total}</td><td class="n">${pct(c.total, a.entraram)}%</td>
        <td class="n">${c.fechou}</td><td class="n">${c.nao_fechou}</td><td class="n">${pct(c.fechou, c.total)}%</td></tr>`,
        )
        .join("") || `<tr><td colspan="6" class="vazio">Sem dados.</td></tr>`
    }
    </tbody></table>`;

  const lista = (titulo: string, itens: Array<{ chave: string; total: number }>, base: number) => `
    <h2>${html(titulo)}</h2>
    <table><tbody>${
      itens
        .map((c) => `<tr><td>${html(c.chave)}</td><td class="n">${c.total}</td><td class="n">${pct(c.total, base)}%</td></tr>`)
        .join("") || `<tr><td class="vazio">Sem dados.</td></tr>`
    }</tbody></table>`;

  const maxDia = Math.max(1, ...a.por_dia.map((d) => d.total));
  const grafico = a.por_dia.length
    ? `<h2>Leads por dia</h2><div class="dias">${a.por_dia
        .map(
          (d) =>
            `<div class="dia"><span class="v">${d.total}</span><span class="col" style="height:${(d.total / maxDia) * 70}px"></span><span class="d">${d.chave.slice(8, 10)}/${d.chave.slice(5, 7)}</span></div>`,
        )
        .join("")}</div>`
    : "";

  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Relatório de leads ${dataBr(periodo.inicio)} a ${dataBr(periodo.fim)}</title>
<style>
@page{size:A4;margin:14mm}
*{box-sizing:border-box}
body{font-family:Arial,Helvetica,sans-serif;color:#1c1c1c;font-size:11px;margin:0}
header{border-bottom:2px solid #b08d57;padding-bottom:8px;margin-bottom:12px}
h1{font-size:18px;margin:0}
.sub{color:#555;margin-top:3px}
.kpis{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;margin:10px 0 4px}
.kpi{border:1px solid #ddd;border-radius:6px;padding:6px}
.kpi b{display:block;font-size:17px}
.kpi span{color:#666;font-size:9.5px}
h2{font-size:12.5px;margin:16px 0 5px;color:#7a5f33}
table{width:100%;border-collapse:collapse}
tr{page-break-inside:avoid}
th,td{border-bottom:1px solid #e6e6e6;padding:3px 4px;text-align:left;vertical-align:top}
th{color:#666;font-weight:600;font-size:10px}
.n{text-align:right;white-space:nowrap}
.barra{height:3px;background:#eee;border-radius:2px;margin-top:2px}
.barra span{display:block;height:3px;background:#b08d57;border-radius:2px}
.duas{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.dias{display:flex;align-items:flex-end;gap:3px;height:105px;border-bottom:1px solid #ccc;padding-top:6px}
.dia{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;min-width:0}
.dia .col{width:70%;background:#b08d57;border-radius:2px 2px 0 0}
.dia .v{font-size:8.5px;color:#444}
.dia .d{font-size:7.5px;color:#777;margin-top:2px}
.vazio{color:#888;text-align:center}
.aviso{background:#fff7e6;border:1px solid #f0d9a8;padding:5px 7px;border-radius:5px;margin-top:6px}
footer{margin-top:14px;color:#888;font-size:9px}
.lista td{font-size:9.5px}
.lista .tel{white-space:nowrap}
</style></head><body>
<header>
  <h1>Relatório de leads</h1>
  <div class="sub">${html(escritorio)} · Período: ${dataBr(periodo.inicio)} a ${dataBr(periodo.fim)}${
    filtrosTexto.length ? ` · Filtros: ${html(filtrosTexto.join(" · "))}` : ""
  }</div>
</header>
<div class="kpis">
  <div class="kpi"><b>${a.entraram}</b><span>Leads que entraram</span></div>
  <div class="kpi"><b>${a.fechou}</b><span>Fecharam</span></div>
  <div class="kpi"><b>${a.nao_fechou}</b><span>Não fecharam</span></div>
  <div class="kpi"><b>${a.em_aberto}</b><span>Em aberto</span></div>
  <div class="kpi"><b>${a.conversao.toLocaleString("pt-BR")}%</b><span>Conversão</span></div>
  <div class="kpi"><b>${a.contratos_no_periodo}</b><span>Contratos no período${
    a.valor_contratos_no_periodo_cents ? ` · ${brl(a.valor_contratos_no_periodo_cents)}` : ""
  }</span></div>
</div>
${a.sem_origem ? `<div class="aviso">${a.sem_origem} lead(s) sem origem informada.</div>` : ""}
${grafico}
<div class="duas"><div>${tabela("Por origem", a.por_origem)}</div><div>${tabela("Por área do caso", a.por_area)}</div></div>
<div class="duas"><div>${tabela("Por estado (DDD)", a.por_uf)}</div><div>${tabela("Por campanha / indicação", a.por_campanha)}</div></div>
<div class="duas"><div>${lista("Etapa atual dos leads", a.por_etapa, a.entraram)}</div><div>${lista("Motivos de não fechar", a.motivos_de_perda, a.nao_fechou)}</div></div>
<h2>Leads do período (${linhas.length})</h2>
<table class="lista"><thead><tr><th>Data</th><th>${semDadosPessoais ? "Lead" : "Nome"}</th>${semDadosPessoais ? "" : "<th>Telefone</th>"}<th>UF</th><th>Origem</th><th>Campanha</th><th>Área</th><th>Etapa</th><th>Situação</th></tr></thead><tbody>
${linhas
  .map(
    (l, i) =>
      `<tr><td>${dataBr(diaEmBrasilia(l.data))}</td><td>${semDadosPessoais ? `Lead ${i + 1}` : html(l.nome)}</td>${semDadosPessoais ? "" : `<td class="tel">${html(telefoneBr(l.telefone))}</td>`}<td>${html(l.uf)}</td><td>${html(l.origem)}</td><td>${html(l.campanha)}</td><td>${html(l.area)}</td><td>${html(l.etapa)}</td><td>${html(l.situacao)}</td></tr>`,
  )
  .join("")}
</tbody></table>
<footer>Régua: "entraram" conta os negócios criados no período; "fecharam" e "não fecharam" é a situação atual deles; "contratos no período" conta os ganhos com data de fechamento no período. Contatos internos e parceiros ficam fora. Estado pelo DDD do telefone.${semDadosPessoais ? " Versão sem dados pessoais dos clientes." : ""}</footer>
</body></html>`;
}
