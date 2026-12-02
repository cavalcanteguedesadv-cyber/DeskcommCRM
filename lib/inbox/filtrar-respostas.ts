import type { GrupoDeRespostas, MessageTemplate } from "@/hooks/inbox/useMessageTemplates";
import { termoSemAcento } from "@/lib/inbox/termo-de-busca";
import { grupoDaResposta } from "@/lib/templates/grupos";

/**
 * AS RESPOSTAS QUE O SLASH-MENU MOSTRA para a consulta digitada (#3245).
 *
 * ─── A busca ATRAVESSA os grupos ────────────────────────────────────────────
 *
 * Este filtro percorre a lista INTEIRA de respostas, nunca "o grupo aberto":
 * quem digita `prazo` tem de achar a resposta mesmo sem lembrar em que etapa
 * ela foi cadastrada. Agrupar é organização da TELA, não um escopo de busca — e
 * é por isso que o filtro continua num único laço, como antes dos grupos.
 *
 * O NOME DO GRUPO entra como campo de busca de propósito: quem lembra da etapa
 * ("negociação") e não do título acha pelas duas portas. `shortcut` e `title`
 * continuam valendo — a assinatura de antes.
 *
 * Função pura e exportada porque é ELA que o teste prende: o filtro não pode
 * morar dentro do JSX sem um lugar único onde a sabotagem o desligue.
 */
export function filtrarRespostas(
  templates: readonly MessageTemplate[],
  query: string,
  grupos: readonly GrupoDeRespostas[] = [],
): MessageTemplate[] {
  // A conta é a do repo, não uma nova: `termoSemAcento` (`lib/inbox/termo-de-busca`)
  // é a mesma régua da busca do Inbox e a que o banco espelha em `f_unaccent`.
  //
  // ⚠️ Os DOIS LADOS passam por ela. Normalizar só o rótulo resolveria metade
  // dos casos: quem digita `Orçamento` continuaria sem achar a resposta
  // cadastrada como "Orcamento". O que a tela MOSTRA não é tocado — o `title`
  // devolvido é o do cadastro, com acento; a normalização morre aqui dentro.
  const q = termoSemAcento(query.trim());
  if (!q) return [...templates];
  return templates.filter((template) => {
    if (termoSemAcento(template.title).includes(q)) return true;
    if (termoSemAcento(template.shortcut ?? "").includes(q)) return true;
    const grupo = grupoDaResposta(template, grupos);
    return grupo ? termoSemAcento(grupo.name).includes(q) : false;
  });
}

