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
