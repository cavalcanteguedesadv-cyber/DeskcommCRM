import { describe, expect, it } from "vitest";

import { janelaDoDia } from "./resumo-do-dia";

describe("janelaDoDia", () => {
  it("às 20h de São Paulo pega o dia local inteiro (03h UTC a 03h UTC)", () => {
    const j = janelaDoDia(new Date("2026-12-09T23:00:00Z"));
    expect(j.dia).toBe("2026-12-09");
    expect(j.inicio).toBe("2026-12-09T03:00:00.000Z");
    expect(j.fim).toBe("2026-12-10T03:00:00.000Z");
  });

  it("aceita um dia pedido e ignora formato inválido", () => {
    expect(janelaDoDia(new Date("2026-12-09T23:00:00Z"), "2026-12-01").dia).toBe("2026-12-01");
    expect(janelaDoDia(new Date("2026-12-09T23:00:00Z"), "ontem").dia).toBe("2026-12-09");
  });
});

import { comRemetente } from "./resumo-do-dia";

describe("comRemetente", () => {
  const base = { direction: "inbound", type: "text", body: "Oi", media_derived_text: null, created_at: "2026-12-09T12:00:00Z" };
  it("põe o nome do participante na fala de grupo", () => {
    const m = comRemetente({ ...base, metadata: { group_sender: { name: "Maria", phone: "+5561999998888", lid: null } } });
    expect(m.body).toBe("(Maria) Oi");
  });
  it("mensagem fora de grupo passa igual", () => {
    expect(comRemetente({ ...base, metadata: {} }).body).toBe("Oi");
  });
});
