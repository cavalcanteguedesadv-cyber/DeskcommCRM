/**
 * O RESUMO DO DIA — a conversa de cada cliente vira um registro para a ficha.
 *
 * Uma vez por dia (20h de São Paulo, pelo scheduler) o CRM junta as mensagens
 * do dia de cada contato marcado como cliente (etiqueta "cliente") e de cada
 * grupo ligado (grupos de comunicação com clientes) que teve mensagem recebida
 * naquele dia, pede à IA do agente um resumo curto e manda tudo para a planilha
 * ponte do escritório (um Apps Script publicado como app da Web). O Sistema
 * Cavalcante & Guedes lê essa planilha, acha o cliente pelo telefone e pede
 * aprovação antes de gravar o registro na ficha.
 *
 * Por que planilha: o Sistema só alcança Google Agenda, Drive, Gmail e Planilhas,
 * e não fala com o CRM direto. Por que só cliente: lead ainda não tem ficha, e
 * cada resumo é uma chamada de IA.
 *
 * Desligado quando `ESCRITORIO_RESUMOS_URL` está vazio.
 */
import { generateText } from "ai";
import type { SupabaseClient } from "@supabase/supabase-js";

import { partesNoFuso, instanteDe } from "@/lib/agenda/fuso";
import { buildModel } from "@/lib/ai/runtime/agent";
import { lerRemetenteDeGrupo } from "@/lib/messaging/remetente-de-grupo";
import { cerebroDaOrganizacao, transcreverConversa, type MensagemDoResumo } from "@/lib/escritorio/resumo-do-caso";

export const FUSO_DO_ESCRITORIO = "America/Sao_Paulo";
export const ETIQUETA_DE_CLIENTE = "cliente";
/** Teto de mensagens lidas por cliente num dia. */
const MENSAGENS_POR_CLIENTE = 300;
/** Teto de clientes resumidos por rodada (protege o crédito e o tempo da rota). */
export const CLIENTES_POR_RODADA = 40;

export const INSTRUCOES_DO_RESUMO_DO_DIA = `Você é assistente de um escritório de advocacia (Cavalcante & Guedes Advogados Associados).
Leia as mensagens de WhatsApp trocadas HOJE entre o escritório e um cliente (às vezes num grupo, com o nome de quem falou entre parênteses) e escreva um registro curto para a ficha do cliente.

Regras:
- Português, frases curtas, sem travessões e sem saudações.
- Use SOMENTE o que está nas mensagens. Não invente fatos, datas, valores, leis ou artigos.
- Não dê opinião jurídica.
- No máximo 6 linhas, neste formato (omita a linha que não tiver conteúdo):
Assunto: do que se tratou, em uma frase.
Cliente: o que o cliente pediu, contou ou enviou.
Escritório: o que foi respondido ou combinado.
Pendências: o que ficou para fazer e quem faz.
Processo: número do processo citado na conversa, se houver.`;

export interface DiaLocal {
  /** AAAA-MM-DD no fuso do escritório. */
  dia: string;
  inicio: string;
  fim: string;
}

/** A janela [00h, 24h) do dia local que contém `agora`, ou do `dia` pedido. */
export function janelaDoDia(agora: Date, dia?: string | null, fuso: string = FUSO_DO_ESCRITORIO): DiaLocal {
  let ano: number, mes: number, d: number;
  const pedido = dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) ? dia : null;
  if (pedido) {
    [ano, mes, d] = pedido.split("-").map(Number) as [number, number, number];
  } else {
    const p = partesNoFuso(agora, fuso);
    ano = p.ano;
    mes = p.mes;
    d = p.dia;
  }
  const inicio = instanteDe({ ano, mes, dia: d, hora: 0, minuto: 0 }, fuso);
  const fim = new Date(instanteDe({ ano, mes, dia: d, hora: 23, minuto: 59 }, fuso).getTime() + 60_000);
  const dois = (n: number) => String(n).padStart(2, "0");
  return { dia: `${ano}-${dois(mes)}-${dois(d)}`, inicio: inicio.toISOString(), fim: fim.toISOString() };
}

export interface LinhaDoResumo {
  /** Chave estável: o mesmo contato no mesmo dia regrava a mesma linha. */
  id: string;
  data: string;
  telefone: string;
  nome: string;
  resumo: string;
  mensagens: number;
  contato_id: string;
}

type ContatoDoDia = { id: string; display_name: string | null; phone_number: string | null; kind: string | null };

export const TIPO_GRUPO = "whatsapp_group";

/** Clientes (etiqueta "cliente") e grupos que receberam ao menos uma mensagem na janela. */
export async function clientesQueFalaramNoDia(
  admin: SupabaseClient,
  orgId: string,
  janela: DiaLocal,
): Promise<ContatoDoDia[]> {
  const { data: entrantes } = await admin
    .from("messages")
    .select("contact_id")
    .eq("organization_id", orgId)
    .eq("direction", "inbound")
    .gte("created_at", janela.inicio)
    .lt("created_at", janela.fim)
    .not("contact_id", "is", null)
    .limit(5000);
  const ids = [...new Set(((entrantes ?? []) as { contact_id: string }[]).map((m) => m.contact_id))];
  if (ids.length === 0) return [];

  const contatos: ContatoDoDia[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await admin
      .from("contacts")
      .select("id, display_name, phone_number, kind")
      .eq("organization_id", orgId)
      .in("id", ids.slice(i, i + 100))
      .or(`tags.cs.{${ETIQUETA_DE_CLIENTE}},kind.eq.${TIPO_GRUPO}`);
    contatos.push(...((data ?? []) as ContatoDoDia[]));
  }
  return contatos.slice(0, CLIENTES_POR_RODADA);
}

/** As mensagens do contato na janela, da mais antiga para a mais nova. */
export async function mensagensDoDia(
  admin: SupabaseClient,
  orgId: string,
  contatoId: string,
  janela: DiaLocal,
): Promise<MensagemDoResumo[]> {
  const { data } = await admin
    .from("messages")
    .select("direction, type, body, media_derived_text, sent_via, created_at, metadata")
    .eq("organization_id", orgId)
    .eq("contact_id", contatoId)
    .gte("created_at", janela.inicio)
    .lt("created_at", janela.fim)
    .order("created_at", { ascending: true })
    .limit(MENSAGENS_POR_CLIENTE);
  return ((data ?? []) as (MensagemDoResumo & { metadata?: unknown })[]).map(comRemetente);
}

/**
 * Em grupo, "Cliente:" não diz quem falou: o nome do participante entra na fala
 * (no texto e na transcrição do áudio). Fora de grupo, a mensagem passa igual.
 */
export function comRemetente(m: MensagemDoResumo & { metadata?: unknown }): MensagemDoResumo {
  const { metadata, ...resto } = m;
  const r = m.direction === "inbound" ? lerRemetenteDeGrupo(metadata) : null;
  if (!r) return resto;
  const quem = r.name ?? r.phone ?? "Participante";
  return {
    ...resto,
    body: resto.body ? `(${quem}) ${resto.body}` : resto.body,
    media_derived_text: resto.media_derived_text ? `(${quem}) ${resto.media_derived_text}` : resto.media_derived_text,
  };
}

type Cerebro = Exclude<Awaited<ReturnType<typeof cerebroDaOrganizacao>>, { erro: string }>;

export async function resumirODia(cerebro: Cerebro, conversa: string): Promise<string> {
  const r = await generateText({
    model: buildModel(cerebro.provider, cerebro.apiKey, cerebro.model, cerebro.baseUrl),
    system: INSTRUCOES_DO_RESUMO_DO_DIA,
    prompt: `Mensagens de hoje:\n\n${conversa}`,
    maxOutputTokens: 400,
  });
  return r.text.trim();
}

export interface RodadaDoResumo {
  dia: string;
  clientes: number;
  resumidos: number;
  falhas: number;
  enviados: number;
  erro?: string;
}

/** Envia as linhas à planilha ponte. O Apps Script regrava pela `id`. */
export async function enviarParaPlanilha(url: string, segredo: string, linhas: LinhaDoResumo[]): Promise<void> {
  const resp = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ segredo, linhas }),
    redirect: "follow",
    signal: AbortSignal.timeout(30_000),
  });
  const texto = await resp.text();
  if (!resp.ok) throw new Error(`planilha respondeu ${resp.status}`);
  let corpo: { ok?: boolean; erro?: string } = {};
  try {
    corpo = JSON.parse(texto) as typeof corpo;
  } catch {
    throw new Error("a planilha não respondeu JSON (confira o endereço do app da Web)");
  }
  if (!corpo.ok) throw new Error(corpo.erro || "a planilha recusou o envio");
}

/** A rodada inteira de uma organização. Nunca lança: o erro vai no retorno. */
export async function rodadaDoResumoDoDia(
  admin: SupabaseClient,
  orgId: string,
  janela: DiaLocal,
  destino: { url: string; segredo: string },
): Promise<RodadaDoResumo> {
  const rodada: RodadaDoResumo = { dia: janela.dia, clientes: 0, resumidos: 0, falhas: 0, enviados: 0 };
  const contatos = await clientesQueFalaramNoDia(admin, orgId, janela);
  rodada.clientes = contatos.length;
  if (contatos.length === 0) return rodada;

  const cerebro = await cerebroDaOrganizacao(admin, orgId);
  if ("erro" in cerebro) return { ...rodada, erro: cerebro.erro };

  const linhas: LinhaDoResumo[] = [];
  for (const c of contatos) {
    const mensagens = await mensagensDoDia(admin, orgId, c.id, janela);
    const conversa = transcreverConversa(mensagens);
    if (!conversa) continue;
    try {
      const grupo = c.kind === TIPO_GRUPO;
      const resumo = await resumirODia(cerebro, grupo ? `(Conversa no grupo de WhatsApp "${c.display_name ?? ""}")\n${conversa}` : conversa);
      if (!resumo) continue;
      linhas.push({
        id: `${janela.dia}_${c.id}`,
        data: janela.dia,
        // Grupo não tem telefone: o Sistema acha o cliente pelo nome do grupo.
        telefone: grupo ? "" : (c.phone_number ?? ""),
        nome: grupo ? `Grupo: ${c.display_name ?? ""}` : (c.display_name ?? ""),
        resumo,
        mensagens: mensagens.length,
        contato_id: c.id,
      });
      rodada.resumidos += 1;
    } catch {
      rodada.falhas += 1;
    }
  }
  if (linhas.length === 0) return rodada;

  try {
    await enviarParaPlanilha(destino.url, destino.segredo, linhas);
    rodada.enviados = linhas.length;
  } catch (err) {
    rodada.erro = err instanceof Error ? err.message : String(err);
  }
  return rodada;
}
