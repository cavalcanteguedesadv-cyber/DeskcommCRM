/**
 * O DESFAZER/REFAZER da caixa de mensagem (Ctrl+Z / Ctrl+Y).
 *
 * O desfazer nativo do navegador só conhece o que foi DIGITADO: tudo o que o
 * compositor escreve por código (resposta rápida, emoji, rascunho da IA, menção)
 * passa por `setText` e apaga a pilha nativa. Resultado medido: inserir uma
 * resposta rápida e apertar Ctrl+Z não devolvia o texto de antes. Esta pilha é
 * nossa, enxerga toda mudança do campo e não depende de como ela chegou.
 *
 * Puro e sem React: a régua de quando uma digitação vira um passo novo mora
 * aqui, e é ela que o teste prende.
 */

export interface HistoricoDoTexto {
  antes: string[];
  depois: string[];
  /** O texto que o campo tem agora, segundo a pilha. */
  atual: string;
  /** Quando a última mudança foi registrada (ms). */
  em: number;
}

/** Quantos passos guardar. Mais que isso o primeiro sai. */
export const LIMITE_DE_PASSOS = 100;
/** Digitação mais espaçada que isto começa um passo novo. */
export const PAUSA_QUE_SEPARA_MS = 1000;

export function novoHistorico(inicial = ""): HistoricoDoTexto {
  return { antes: [], depois: [], atual: inicial, em: 0 };
}

/**
 * Registra o texto novo do campo. Letras digitadas em sequência viram UM passo
 * (como no Word); uma pausa, um espaço, ou uma mudança grande (colar, resposta
 * rápida, apagar a seleção) começam outro.
 */
export function registrarMudanca(h: HistoricoDoTexto, novo: string, agora: number): HistoricoDoTexto {
  if (novo === h.atual) return h;
  const pequena = Math.abs(novo.length - h.atual.length) <= 1;
  const continuaDigitando =
    pequena && agora - h.em < PAUSA_QUE_SEPARA_MS && h.antes.length > 0 && !/\s$/.test(h.atual);
  const antes = continuaDigitando ? h.antes : [...h.antes, h.atual].slice(-LIMITE_DE_PASSOS);
  return { antes, depois: [], atual: novo, em: agora };
}

export function desfazer(h: HistoricoDoTexto): { historico: HistoricoDoTexto; texto: string } | null {
  if (h.antes.length === 0) return null;
  const texto = h.antes[h.antes.length - 1]!;
  return {
    texto,
    historico: { antes: h.antes.slice(0, -1), depois: [...h.depois, h.atual], atual: texto, em: 0 },
  };
}

export function refazer(h: HistoricoDoTexto): { historico: HistoricoDoTexto; texto: string } | null {
  if (h.depois.length === 0) return null;
  const texto = h.depois[h.depois.length - 1]!;
  return {
    texto,
    historico: { antes: [...h.antes, h.atual], depois: h.depois.slice(0, -1), atual: texto, em: 0 },
  };
}

/** Ctrl+Z (ou ⌘Z) sem Shift. */
export function ehAtalhoDeDesfazer(e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): boolean {
  return (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "z";
}

/** Ctrl+Y, ou Ctrl+Shift+Z (⌘⇧Z no Mac). */
export function ehAtalhoDeRefazer(e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
  const tecla = e.key.toLowerCase();
  return (tecla === "y" && !e.shiftKey) || (tecla === "z" && e.shiftKey);
}
