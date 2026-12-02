import { describe, expect, it } from "vitest";
import {
  centavosParaReais,
  lerFollowupsEnviados,
  origemDeduzida,
  reaisParaCentavos,
  rotuloDaOrigem,
} from "./campos-do-escritorio";
import { dddDoTelefone, ufPeloTelefone, UF_NAO_IDENTIFICADA } from "./uf-pelo-ddd";

describe("campos do escritório", () => {
  it("converte reais escritos de vários jeitos em centavos", () => {
    expect(reaisParaCentavos("1.500")).toBe(150000);
    expect(reaisParaCentavos("R$ 2.000,50")).toBe(200050);
    expect(reaisParaCentavos("1500.5")).toBe(150050);
    expect(reaisParaCentavos("")).toBeNull();
    expect(centavosParaReais(150000)).toBe("1.500,00");
  });

  it("origem: rótulo legível e dedução do anúncio da Meta", () => {
    expect(rotuloDaOrigem("indicacao")).toBe("Indicação");
    expect(rotuloDaOrigem(undefined)).toBe("Sem origem informada");
    expect(origemDeduzida({ source: "meta_ads" })).toBe("instagram_anuncio");
    expect(origemDeduzida({ source: "whatsapp", tags: [] })).toBeNull();
  });

  it("contador de follow-ups nunca fica negativo nem quebrado", () => {
    expect(lerFollowupsEnviados({ followups_enviados: 2 })).toBe(2);
    expect(lerFollowupsEnviados({ followups_enviados: -1 })).toBe(0);
    expect(lerFollowupsEnviados(null)).toBe(0);
  });
});

describe("UF pelo DDD", () => {
  it("identifica a UF dos números brasileiros", () => {
    expect(ufPeloTelefone("+5561996529869")).toBe("DF");
    expect(ufPeloTelefone("+556196529869")).toBe("DF");
    expect(ufPeloTelefone("+5562999990000")).toBe("GO");
    expect(ufPeloTelefone("+5511988887777")).toBe("SP");
    expect(dddDoTelefone("+5571988887777")).toBe("71");
  });

  it("número estrangeiro, curto ou ausente não inventa estado", () => {
    expect(ufPeloTelefone("+351912345678")).toBe(UF_NAO_IDENTIFICADA);
    expect(ufPeloTelefone(null)).toBe(UF_NAO_IDENTIFICADA);
    expect(ufPeloTelefone("+55123")).toBe(UF_NAO_IDENTIFICADA);
  });
});
