import { describe, expect, it } from "vitest";
import {
  agregar,
  campanhasDas,
  filtrarLinhas,
  foraDaConta,
  herdarDoMesmoContato,
  montarRelatorio,
  periodosProntos,
  relatorioEmCsv,
  relatorioEmHtml,
  telefoneBr,
  type LinhaDoRelatorio,
} from "./relatorio-de-leads";

const base = (p: Partial<LinhaDoRelatorio>): LinhaDoRelatorio => ({
  id: Math.random().toString(36).slice(2),
  title: "Lead",
  status: "open",
  stage_id: "e1",
  value_cents: null,
  lost_reason: null,
  source: "whatsapp",
  tags: [],
  custom_fields: {},
  created_at: "2026-11-03T12:00:00Z",
  closed_at: null,
  contato: { name: "Fulano", phone_number: "+5561999990000", tags: [] },
  ...p,
});

describe("relatório de leads", () => {
  const etapas = { e1: "Entrada", e2: "Contrato fechado", e3: "Não fechou" };

  it("conta por origem, UF e situação, e deixa os operacionais fora", () => {
    const criados = [
      base({ custom_fields: { origem: "google_ads", campanha: "Criminal" } }),
      base({ custom_fields: { origem: "google_ads" }, status: "won", stage_id: "e2", value_cents: 300000, closed_at: "2026-11-10T00:00:00Z" }),
      base({ custom_fields: { origem: "indicacao", campanha: "Dr. João" }, contato: { name: "B", phone_number: "+5562988887777", tags: [] } }),
      base({ source: "meta_ads", status: "lost", stage_id: "e3", lost_reason: "Honorários" }),
      base({ contato: { name: "Nosso", phone_number: "+5561911112222", tags: ["Operacional"] } }),
    ];
    const r = montarRelatorio({ inicio: "2026-11-01", fim: "2026-11-15" }, criados, [criados[1]!], etapas);
    expect(r.entraram).toBe(4);
    expect(r.fora_da_conta).toBe(1);
    expect(r.fechou).toBe(1);
    expect(r.nao_fechou).toBe(1);
    expect(r.conversao).toBe(25);
    expect(r.por_origem[0]).toMatchObject({ chave: "Google Ads", total: 2, fechou: 1, valor_fechado_cents: 300000 });
    expect(r.por_origem.find((o) => o.chave === "Instagram anúncio (Meta Ads)")?.total).toBe(1);
    expect(r.por_uf.find((u) => u.chave === "GO")?.total).toBe(1);
    expect(r.motivos_de_perda).toEqual([{ chave: "Honorários", total: 1 }]);
    expect(r.contratos_no_periodo).toBe(1);
    expect(r.valor_contratos_no_periodo_cents).toBe(300000);
    expect(r.por_campanha.some((c) => c.chave === "Indicação · Dr. João")).toBe(true);
  });

  it("etiqueta de fora da conta ignora maiúsculas e espaços", () => {
    expect(foraDaConta([" Parceiro "])).toBe(true);
    expect(foraDaConta(["cliente"])).toBe(false);
  });

  it("quinzenas: dia 10 pega 1 a 15 e a anterior do mês passado", () => {
    const p = periodosProntos(new Date(2026, 11, 10));
    expect(p.find((x) => x.id === "quinzena-atual")).toMatchObject({ inicio: "2026-12-01", fim: "2026-12-15" });
    expect(p.find((x) => x.id === "quinzena-anterior")).toMatchObject({ inicio: "2026-11-16", fim: "2026-11-30" });
    expect(p.find((x) => x.id === "mes-anterior")).toMatchObject({ inicio: "2026-11-01", fim: "2026-11-30" });
  });

  it("CSV abre no Excel em português", () => {
    const r = montarRelatorio({ inicio: "2026-11-01", fim: "2026-11-30" }, [base({ value_cents: 150050 })], [], etapas);
    const csv = relatorioEmCsv(r.linhas);
    expect(csv.startsWith("﻿Data;Nome")).toBe(true);
    expect(csv).toContain("03/11/2026;Fulano;(61) 99999-0000;DF;Sem origem informada;;Área não informada;Entrada;Em aberto;;1500,50");
  });

  it("área pelo campo ou pela etiqueta, e o filtro refaz a conta", () => {
    const criados = [
      base({ custom_fields: { origem: "google_ads", area: "criminal" } }),
      base({ custom_fields: { origem: "google_ads" }, tags: ["trabalhista"], contato: { name: "X", phone_number: "+5562988887777", tags: [] } }),
      base({ custom_fields: { origem: "indicacao" }, status: "won", stage_id: "e2", value_cents: 100000 }),
    ];
    const r = montarRelatorio({ inicio: "2026-11-01", fim: "2026-11-30" }, criados, [], etapas);
    expect(r.por_area.map((a) => a.chave).sort()).toEqual(["Criminal", "Trabalhista", "Área não informada"].sort());
    const soGoogle = agregar(filtrarLinhas(r.linhas, { origem: "Google Ads" }), []);
    expect(soGoogle.entraram).toBe(2);
    expect(soGoogle.por_uf.map((u) => u.chave).sort()).toEqual(["DF", "GO"]);
    expect(agregar(filtrarLinhas(r.linhas, { uf: "GO" }), []).entraram).toBe(1);
    expect(r.por_dia).toEqual([{ chave: "2026-11-03", total: 3 }]);
    const pagina = relatorioEmHtml(soGoogle, r.periodo, { origem: "Google Ads" }, r.linhas, "Escritório <X>");
    expect(pagina).toContain("Filtros: Origem: Google Ads");
    expect(pagina).toContain("Escritório &lt;X&gt;");
  });

  it("campanha filtra, o lead tirado à mão sai da conta e o PDF da agência não leva nome", () => {
    const criados = [
      base({ id: "a", custom_fields: { origem: "google_ads", campanha: "Criminal Google (Vkron)" } }),
      base({ id: "b", custom_fields: { origem: "google_ads", campanha: "Criminal Google (Vkron)", fora_do_relatorio: true } }),
      base({ id: "c", custom_fields: { origem: "instagram_anuncio" }, contato: { name: "Maria Secreta", phone_number: "+5561911110000", tags: [] } }),
    ];
    const r = montarRelatorio({ inicio: "2026-11-01", fim: "2026-11-30" }, criados, [], etapas);
    expect(r.entraram).toBe(2);
    expect(r.linhas.find((l) => l.id === "b")?.excluido).toBe(true);
    expect(campanhasDas(r.linhas)).toEqual(["Criminal Google (Vkron)", "(sem campanha)"]);
    const vkron = filtrarLinhas(r.linhas, { campanha: "Criminal Google (Vkron)" });
    expect(vkron.map((l) => l.id)).toEqual(["a"]);
    expect(filtrarLinhas(r.linhas, { campanha: "Criminal Google (Vkron)" }, true).map((l) => l.id)).toEqual(["a", "b"]);
    expect(filtrarLinhas(r.linhas, { campanha: "(sem campanha)" }).map((l) => l.id)).toEqual(["c"]);
    const pagina = relatorioEmHtml(agregar(r.linhas, []), r.periodo, {}, r.linhas, "X", true);
    expect(pagina).not.toContain("Maria Secreta");
    expect(pagina).toContain("Lead 1");
    const csv = relatorioEmCsv(r.linhas, true);
    expect(csv).not.toContain("Maria Secreta");
    expect(csv).not.toContain("+5561911110000");
  });
});

describe("negócios do mesmo contato e telefone no PDF (dez/2026)", () => {
  it("o negócio sem origem herda do outro negócio do mesmo contato; o próprio valor vence", () => {
    const vazio = base({ id: "a", contact_id: "c1", custom_fields: {} });
    const proprio = base({ id: "b", contact_id: "c2", custom_fields: { origem: "indicacao" } });
    const sozinho = base({ id: "d", contact_id: "c3", custom_fields: {} });
    const outros = [
      { id: "x", contact_id: "c1", custom_fields: { origem: "google_ads" }, updated_at: "2026-12-01T00:00:00Z" },
      { id: "y", contact_id: "c1", custom_fields: { origem: "instagram_organico", campanha: "Reels" }, updated_at: "2026-12-10T00:00:00Z" },
      { id: "z", contact_id: "c2", custom_fields: { origem: "google_ads", area: "criminal" }, updated_at: "2026-12-10T00:00:00Z" },
      { id: "d", contact_id: "c3", custom_fields: {}, updated_at: null },
    ];
    const [a, b, d] = herdarDoMesmoContato([vazio, proprio, sozinho], outros);
    expect(a!.custom_fields).toEqual({ origem: "instagram_organico", campanha: "Reels" });
    expect(b!.custom_fields).toEqual({ origem: "indicacao", area: "criminal" });
    expect(d).toBe(sozinho);
  });

  it("PDF com dados pessoais leva nome e telefone; sem dados, nenhum dos dois", () => {
    const r = montarRelatorio({ inicio: "2026-11-01", fim: "2026-11-15" }, [base({ contato: { name: "Maria Silva", phone_number: "+5561999990000", tags: [] } })], [], { e1: "Entrada" });
    const com = relatorioEmHtml(r, r.periodo, {}, r.linhas, "Escritório", false);
    expect(com).toContain("Maria Silva");
    expect(com).toContain("(61) 99999-0000");
    const sem = relatorioEmHtml(r, r.periodo, {}, r.linhas, "Escritório", true);
    expect(sem).not.toContain("Maria Silva");
    expect(sem).not.toContain("99999-0000");
    expect(telefoneBr("+556133334444")).toBe("(61) 3333-4444");
  });
});
