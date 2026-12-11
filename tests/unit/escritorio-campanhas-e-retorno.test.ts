import { describe, expect, it } from "vitest";

import {
  campanhasDistintas,
  chaveDaCampanha,
  mesCurto,
  retornoDeOutroMes,
} from "@/lib/escritorio/campos-do-escritorio";

describe("lista de campanhas do escritório", () => {
  it("junta grafias diferentes da mesma campanha e escolhe a mais usada", () => {
    expect(
      campanhasDistintas(["Instagram Orgânico", "instagram organico", "Instagram Orgânico", "", null, "Criminal Google"]),
    ).toEqual(["Criminal Google", "Instagram Orgânico"]);
  });
  it("compara sem acento, caixa e espaços extras", () => {
    expect(chaveDaCampanha("  Indicação   Dr. Fulano ")).toBe("indicacao dr. fulano");
  });
});

describe("lead de outro mês", () => {
  it("marca quando o retorno é em mês diferente do primeiro contato (horário de Brasília)", () => {
    expect(retornoDeOutroMes({ primeiro_contato_em: "2026-11-20T15:00:00Z", em: "2026-12-11T15:00:00Z" })).toBe(true);
    expect(retornoDeOutroMes({ primeiro_contato_em: "2026-12-01T15:00:00Z", em: "2026-12-11T15:00:00Z" })).toBe(false);
    // 01/12 às 01h UTC ainda é 30/11 em Brasília
    expect(retornoDeOutroMes({ primeiro_contato_em: "2026-12-01T01:00:00Z", em: "2026-12-11T15:00:00Z" })).toBe(true);
    expect(retornoDeOutroMes({ primeiro_contato_em: null, em: "2026-12-11T15:00:00Z" })).toBe(false);
  });
  it("escreve o mês curto", () => {
    expect(mesCurto("2026-11-20T15:00:00Z")).toBe("nov/2026");
  });
});
