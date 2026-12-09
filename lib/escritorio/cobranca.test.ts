import { describe, expect, it } from "vitest";

import { filaDoDia, lerLinhas, saudacaoAgora, textoParaEnviar } from "./cobranca";

const base = { etapa: "dia", cliente: "Maria", telefone: "55 (11) 99999-0000", valor: "R$ 500,00", vencimento: "2026-12-10", mensagem: "{saudacao}, Maria.", status: "", enviado_em: "", enviado_por: "" };

describe("fila de cobrança do escritório", () => {
  it("lê a planilha, limpa o telefone e descarta linha sem id, texto ou data", () => {
    const l = lerLinhas([
      { ...base, id: "a", data_envio: "2026-12-10" },
      { ...base, id: "", data_envio: "2026-12-10" },
      { ...base, id: "b", data_envio: "" },
      { ...base, id: "c", data_envio: "2026-12-10", mensagem: "  " },
    ]);
    expect(l.map((x) => x.id)).toEqual(["a"]);
    expect(l[0]!.telefone).toBe("5511999990000");
    expect(l[0]!.status).toBe("pendente");
  });

  it("separa o que sai hoje, o que vem nos próximos dias e o que já foi feito", () => {
    const l = lerLinhas([
      { ...base, id: "atrasada", data_envio: "2026-12-01" },
      { ...base, id: "hoje", data_envio: "2026-12-10" },
      { ...base, id: "semana", data_envio: "2026-12-15" },
      { ...base, id: "longe", data_envio: "2027-01-30" },
      { ...base, id: "feita", data_envio: "2026-12-09", status: "enviado", enviado_em: "2026-12-09T13:00:00Z" },
      { ...base, id: "velha", data_envio: "2026-11-01", status: "enviado", enviado_em: "2026-11-01T13:00:00Z" },
    ]);
    const f = filaDoDia(l, "2026-12-10");
    expect(f.paraEnviar.map((x) => x.id)).toEqual(["atrasada", "hoje"]);
    expect(f.proximas.map((x) => x.id)).toEqual(["semana"]);
    expect(f.feitas.map((x) => x.id)).toEqual(["feita"]);
  });

  it("troca a saudação pela hora de São Paulo", () => {
    expect(saudacaoAgora(new Date("2026-12-10T12:00:00Z"))).toBe("Bom dia");
    expect(saudacaoAgora(new Date("2026-12-10T18:00:00Z"))).toBe("Boa tarde");
    expect(textoParaEnviar("{saudacao}, Maria.", new Date("2026-12-10T23:30:00Z"))).toBe("Boa noite, Maria.");
  });
});
