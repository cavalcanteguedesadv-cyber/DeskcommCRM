import { describe, expect, it } from "vitest";
import { foraDaConta, montarRelatorio, periodosProntos, relatorioEmCsv, type LinhaDoRelatorio } from "./relatorio-de-leads";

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
    const csv = relatorioEmCsv(r);
    expect(csv.startsWith("﻿Data;Nome")).toBe(true);
    expect(csv).toContain("03/11/2026;Fulano;+5561999990000;DF;Sem origem informada;;Entrada;Em aberto;;1500,50");
  });
});
