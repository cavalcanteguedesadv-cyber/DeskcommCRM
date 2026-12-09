/**
 * A FILA DE COBRANÇA DO ESCRITÓRIO (fork Cavalcante & Guedes).
 *
 * O Controle financeiro do Sistema Cavalcante & Guedes monta, para cada parcela
 * em aberto, as mensagens da régua (antes do vencimento, no dia, 1, 5 e 15 dias
 * depois, e o agradecimento depois do pagamento) e grava essa fila na aba
 * "Cobrancas" da planilha ponte. O CRM lê a fila pelo mesmo Apps Script do
 * resumo do dia, mostra o que vence hoje na tela Cobranças, e quem atende envia
 * uma a uma ou todas de uma vez. Cada envio volta à planilha como "enviado", e o
 * financeiro marca a etapa como feita na próxima vez que for aberto.
 *
 * Nada é enviado sozinho: o envio sai do navegador de quem clicou, pela mesma
 * rota de mensagens do Inbox, com todas as regras do canal.
 *
 * Desligado quando `ESCRITORIO_RESUMOS_URL` está vazio.
 */
import { partesNoFuso } from "@/lib/agenda/fuso";

export const FUSO_DA_COBRANCA = "America/Sao_Paulo";

export type StatusDaCobranca = "pendente" | "enviado" | "ignorado";

export interface LinhaDaCobranca {
  /** Parcela + etapa (+ data, na etapa que se repete). Estável entre sincronizações. */
  id: string;
  /** AAAA-MM-DD: a partir de quando a mensagem pode sair. */
  data_envio: string;
  etapa: string;
  cliente: string;
  telefone: string;
  valor: string;
  vencimento: string;
  /** Texto pronto. `{saudacao}` é trocado na hora do envio (bom dia, boa tarde...). */
  mensagem: string;
  status: StatusDaCobranca;
  enviado_em: string;
  enviado_por: string;
}

export const ROTULO_DA_ETAPA: Record<string, string> = {
  antes: "Lembrete antes do vencimento",
  dia: "Vence hoje",
  d1: "1 dia de atraso",
  d5: "5 dias de atraso",
  d15: "15 dias ou mais de atraso",
  pago: "Agradecimento pelo pagamento",
};

/** Dias que uma mensagem já enviada continua aparecendo na tela, como histórico. */
export const DIAS_DE_HISTORICO = 7;

export function hojeNoEscritorio(agora: Date = new Date()): string {
  const p = partesNoFuso(agora, FUSO_DA_COBRANCA);
  const dois = (n: number) => String(n).padStart(2, "0");
  return `${p.ano}-${dois(p.mes)}-${dois(p.dia)}`;
}

export function saudacaoAgora(agora: Date = new Date()): string {
  const h = partesNoFuso(agora, FUSO_DA_COBRANCA).hora;
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

export function textoParaEnviar(mensagem: string, agora: Date = new Date()): string {
  return mensagem.replace(/\{saudacao\}/g, saudacaoAgora(agora)).trim();
}

function normalizarStatus(s: string): StatusDaCobranca {
  const v = s.trim().toLowerCase();
  return v === "enviado" || v === "ignorado" ? v : "pendente";
}

/** Converte o que a planilha devolve, descartando linha sem id, telefone ou texto. */
export function lerLinhas(brutas: unknown): LinhaDaCobranca[] {
  if (!Array.isArray(brutas)) return [];
  const s = (v: unknown) => (v == null ? "" : String(v)).trim();
  return brutas
    .map((b) => {
      const o = (b ?? {}) as Record<string, unknown>;
      return {
        id: s(o.id),
        data_envio: s(o.data_envio).slice(0, 10),
        etapa: s(o.etapa),
        cliente: s(o.cliente),
        telefone: s(o.telefone).replace(/\D/g, ""),
        valor: s(o.valor),
        vencimento: s(o.vencimento),
        mensagem: (o.mensagem == null ? "" : String(o.mensagem)).trim(),
        status: normalizarStatus(s(o.status)),
        enviado_em: s(o.enviado_em),
        enviado_por: s(o.enviado_por),
      };
    })
    .filter((l) => l.id && l.mensagem && /^\d{4}-\d{2}-\d{2}$/.test(l.data_envio));
}

function diasEntre(a: string, b: string): number {
  const [ya, ma, da] = a.split("-").map(Number) as [number, number, number];
  const [yb, mb, db] = b.split("-").map(Number) as [number, number, number];
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 864e5);
}

export interface FilaDoDia {
  hoje: string;
  /** Pendentes com data de envio até hoje: é o que a tela oferece para enviar. */
  paraEnviar: LinhaDaCobranca[];
  /** Pendentes dos próximos dias, só para conferência. */
  proximas: LinhaDaCobranca[];
  /** Enviadas ou ignoradas nos últimos dias. */
  feitas: LinhaDaCobranca[];
}

export function filaDoDia(linhas: LinhaDaCobranca[], hoje: string): FilaDoDia {
  const porData = (a: LinhaDaCobranca, b: LinhaDaCobranca) =>
    a.data_envio.localeCompare(b.data_envio) || a.cliente.localeCompare(b.cliente);
  const pend = linhas.filter((l) => l.status === "pendente");
  return {
    hoje,
    paraEnviar: pend.filter((l) => l.data_envio <= hoje).sort(porData),
    proximas: pend.filter((l) => l.data_envio > hoje && diasEntre(hoje, l.data_envio) <= 7).sort(porData),
    feitas: linhas
      .filter((l) => l.status !== "pendente")
      .filter((l) => {
        const dia = l.enviado_em.slice(0, 10);
        return !/^\d{4}-\d{2}-\d{2}$/.test(dia) || diasEntre(dia, hoje) <= DIAS_DE_HISTORICO;
      })
      .sort((a, b) => b.enviado_em.localeCompare(a.enviado_em)),
  };
}

/** Conversa com o Apps Script da planilha ponte. Lança com mensagem legível. */
export async function chamarPlanilha<T extends { ok?: boolean; erro?: string }>(
  url: string,
  corpo: Record<string, unknown>,
): Promise<T> {
  const resp = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
    redirect: "follow",
    signal: AbortSignal.timeout(30_000),
  });
  const texto = await resp.text();
  if (!resp.ok) throw new Error(`a planilha respondeu ${resp.status}`);
  let json: T;
  try {
    json = JSON.parse(texto) as T;
  } catch {
    throw new Error("a planilha não respondeu JSON (confira o endereço do app da Web)");
  }
  if (!json.ok) throw new Error(json.erro || "a planilha recusou o pedido");
  return json;
}
