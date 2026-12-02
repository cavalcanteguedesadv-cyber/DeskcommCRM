import { describe, expect, it } from "vitest";
import {
  desfazer,
  ehAtalhoDeDesfazer,
  ehAtalhoDeRefazer,
  novoHistorico,
  refazer,
  registrarMudanca,
} from "./historico-do-texto";

function digitar(texto: string, inicio = 0) {
  let h = novoHistorico("");
  let t = inicio;
  let atual = "";
  for (const letra of texto) {
    atual += letra;
    t += 100;
    h = registrarMudanca(h, atual, t);
  }
  return { h, t };
}

describe("historico do texto", () => {
  it("desfaz a resposta rápida inserida por código e volta ao que estava escrito", () => {
    const { h: h0, t } = digitar("Olá");
    let h = h0;
    h = registrarMudanca(h, "Olá Maria, tudo bem? Somos o escritório…", t + 50);
    const passo = desfazer(h);
    expect(passo?.texto).toBe("Olá");
  });

  it("junta letras digitadas em sequência num passo só e separa por palavra", () => {
    const { h } = digitar("bom dia");
    const um = desfazer(h)!;
    expect(um.texto).toBe("bom ");
    const dois = desfazer(um.historico)!;
    expect(dois.texto).toBe("");
  });

  it("uma pausa longa começa um passo novo", () => {
    let h = novoHistorico("");
    h = registrarMudanca(h, "a", 100);
    h = registrarMudanca(h, "ab", 5000);
    expect(desfazer(h)?.texto).toBe("a");
  });

  it("refaz o que foi desfeito e esquece o refazer quando se digita de novo", () => {
    let h = novoHistorico("");
    h = registrarMudanca(h, "texto inteiro", 100);
    const d = desfazer(h)!;
    expect(refazer(d.historico)?.texto).toBe("texto inteiro");
    const novo = registrarMudanca(d.historico, "x", 9000);
    expect(refazer(novo)).toBeNull();
  });

  it("sem nada para desfazer devolve null", () => {
    expect(desfazer(novoHistorico("abc"))).toBeNull();
  });

  it("reconhece os atalhos", () => {
    const base = { ctrlKey: true, metaKey: false, shiftKey: false, altKey: false };
    expect(ehAtalhoDeDesfazer({ ...base, key: "z" })).toBe(true);
    expect(ehAtalhoDeDesfazer({ ...base, key: "Z", shiftKey: true })).toBe(false);
    expect(ehAtalhoDeRefazer({ ...base, key: "y" })).toBe(true);
    expect(ehAtalhoDeRefazer({ ...base, key: "Z", shiftKey: true })).toBe(true);
    expect(ehAtalhoDeRefazer({ ...base, key: "z" })).toBe(false);
  });
});
