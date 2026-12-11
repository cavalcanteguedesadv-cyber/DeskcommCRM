/**
 * O LEAD QUE VOLTA NÃO VIRA CARD DUPLICADO — regra do escritório (dez/2026).
 *
 * O produto cria um card novo sempre que o contato escreve e não tem negócio
 * ABERTO. No escritório isso enchia o funil de duplicados: o atendimento era
 * encerrado, a pessoa mandava "obrigado" ou voltava semanas depois, e nascia
 * outro card vazio em "Contato inicial", com o histórico preso no antigo.
 *
 * A regra daqui, chamada por `garantirLeadDaConversa` logo antes de criar card:
 *
 *  • o último negócio do contato foi PERDIDO → o MESMO card volta ao funil (na
 *    etapa de onde saiu, ou na primeira aberta do funil dele). Nada é copiado.
 *  • o último negócio foi GANHO (cliente que fechou) → o card NÃO é movido,
 *    porque movê-lo desfaria o contrato fechado nos relatórios e na meta. Ele
 *    recebe o aviso de retorno, e quem atende decide se abre negócio novo pelo
 *    botão "Novo negócio".
 *
 * Nos dois casos o card guarda `custom_fields.retorno` e, se o retorno é num
 * mês diferente do primeiro contato, ganha a etiqueta "Lead de outro mês", que
 * aparece no quadro e na lateral do Inbox.
 *
 * `null` é "siga como antes" (nenhum negócio encerrado, ou falha de leitura):
 * o card novo continua sendo o desfecho seguro, porque não criar nada faria a
 * pessoa sumir do funil.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { emitLeadActivity } from "@/lib/leads/activity-emitter";
import { logger } from "@/lib/logger";

import {
  CHAVE_RETORNO,
  TAG_LEAD_DE_OUTRO_MES,
  lerRetorno,
  mesCurto,
  retornoDeOutroMes,
  type RetornoDoLead,
} from "./campos-do-escritorio";

export interface RetornoAplicado {
  leadId: string;
  estava: "won" | "lost";
  outroMes: boolean;
}

interface Encerrado {
  id: string;
  pipeline_id: string;
  stage_id: string;
  status: "won" | "lost";
  lost_from_stage_id: string | null;
  created_at: string | null;
  closed_at: string | null;
  custom_fields: Record<string, unknown> | null;
  tags: string[] | null;
}

async function etapaAberta(
  db: SupabaseClient,
  organizationId: string,
  pipelineId: string,
  preferida: string | null,
): Promise<string | null> {
  if (preferida) {
    const { data } = await db
      .from("crm_stages")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("pipeline_id", pipelineId)
      .eq("id", preferida)
      .eq("is_archived", false)
      .eq("is_won", false)
      .eq("is_lost", false)
      .maybeSingle();
    if (data?.id) return data.id as string;
  }
  const { data } = await db
    .from("crm_stages")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("pipeline_id", pipelineId)
    .eq("is_archived", false)
    .eq("is_won", false)
    .eq("is_lost", false)
    .order("position", { ascending: true })
    .limit(1)
    .maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

type DadosDoRetorno = { organizationId: string; contactId: string; conversationId: string; agora?: Date };

/** Nunca lança: qualquer falha vira "siga o padrão", e a mensagem não se perde. */
export async function retomarNegocioEncerrado(db: SupabaseClient, dados: DadosDoRetorno): Promise<RetornoAplicado | null> {
  try {
    return await retomar(db, dados);
  } catch (err) {
    logger.warn("[retorno-do-lead] falhou — segue o padrão (card novo)", {
      organization_id: dados.organizationId,
      contact_id: dados.contactId,
      error: (err instanceof Error ? err.message : String(err)).slice(0, 120),
    });
    return null;
  }
}

async function retomar(db: SupabaseClient, dados: DadosDoRetorno): Promise<RetornoAplicado | null> {
  const { organizationId, contactId, conversationId } = dados;
  const agora = (dados.agora ?? new Date()).toISOString();

  const { data, error } = await db
    .from("crm_leads")
    .select("id, pipeline_id, stage_id, status, lost_from_stage_id, created_at, closed_at, custom_fields, tags")
    .eq("organization_id", organizationId)
    .eq("contact_id", contactId)
    .in("status", ["won", "lost"])
    .order("closed_at", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    logger.warn("[retorno-do-lead] leitura falhou — segue o padrão (card novo)", {
      organization_id: organizationId,
      contact_id: contactId,
      error: error.message.slice(0, 120),
    });
    return null;
  }
  if (!data) return null;
  const antigo = data as unknown as Encerrado;
  if (antigo.status !== "won" && antigo.status !== "lost") return null;

  const custom = antigo.custom_fields ?? {};
  const anterior = lerRetorno(custom);
  const retorno: RetornoDoLead = {
    em: agora,
    primeiro_contato_em: antigo.created_at,
    estava: antigo.status,
    vezes: (anterior?.vezes ?? 0) + 1,
  };
  const outroMes = retornoDeOutroMes(retorno);
  const tagsAtuais = antigo.tags ?? [];
  const tags =
    outroMes && !tagsAtuais.includes(TAG_LEAD_DE_OUTRO_MES) ? [...tagsAtuais, TAG_LEAD_DE_OUTRO_MES] : tagsAtuais;
  const patch: Record<string, unknown> = { custom_fields: { ...custom, [CHAVE_RETORNO]: retorno }, tags };

  if (antigo.status === "lost") {
    const etapa = await etapaAberta(db, organizationId, antigo.pipeline_id, antigo.lost_from_stage_id);
    if (!etapa) return null; // funil sem etapa aberta: o padrão decide
    patch.stage_id = etapa;
  }

  // `.eq("status", ...)` é a trava de concorrência: duas mensagens juntas leem o
  // mesmo encerrado, e só a primeira escreve. A segunda não cria card: o
  // negócio já foi retomado pela primeira.
  const { data: escrito, error: erroDaEscrita } = await db
    .from("crm_leads")
    .update(patch)
    .eq("organization_id", organizationId)
    .eq("id", antigo.id)
    .eq("status", antigo.status)
    .select("id")
    .maybeSingle();
  if (erroDaEscrita) {
    logger.warn("[retorno-do-lead] escrita falhou — segue o padrão (card novo)", {
      organization_id: organizationId,
      lead_id: antigo.id,
      error: erroDaEscrita.message.slice(0, 120),
    });
    return null;
  }
  if (!escrito) return { leadId: antigo.id, estava: antigo.status, outroMes };

  const quando = mesCurto(antigo.created_at);
  const registro = await emitLeadActivity(db, {
    organizationId,
    leadId: antigo.id,
    contactId,
    type: antigo.status === "lost" ? "lead_reopened" : "note",
    sourceModule: "canal.ingest",
    sourceId: conversationId,
    actor: { type: "webhook_source", id: "canal-inbound" },
    reason:
      antigo.status === "lost"
        ? `o contato voltou a escrever e o negócio voltou ao funil${outroMes ? ` (lead de outro mês: primeiro contato em ${quando})` : ""}`
        : `cliente que já fechou voltou a escrever${outroMes ? ` (primeiro contato em ${quando})` : ""}; nenhum card novo foi criado`,
    payload: { conversation_id: conversationId, retorno },
  });
  if (!registro.ok) {
    logger.warn("[retorno-do-lead] atividade não registrada", {
      organization_id: organizationId,
      lead_id: antigo.id,
      error: registro.error?.slice(0, 120),
    });
  }
  return { leadId: antigo.id, estava: antigo.status, outroMes };
}
