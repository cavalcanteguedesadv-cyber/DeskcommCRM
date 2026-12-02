/**
 * POST /api/v1/contacts/[id]/resumo-do-caso — gera (ou refaz) o resumo do caso
 * pela IA e guarda no contato. Ver `lib/escritorio/resumo-do-caso.ts`.
 *
 * Só sob clique, agent+, com a chave do agente da organização. As mensagens são
 * lidas com o cliente do usuário (RLS) e com o filtro explícito da organização;
 * o admin só resolve o modelo do agente.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { CHAVE_RESUMO_DO_CASO, mesclarCamposDoContato, type ResumoDoCaso } from "@/lib/escritorio/campos-do-contato";
import {
  MAXIMO_DE_MENSAGENS,
  cerebroDaOrganizacao,
  gerarResumoDoCaso,
  transcreverConversa,
  type MensagemDoResumo,
} from "@/lib/escritorio/resumo-do-caso";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "contacts" });
  if (!authz.ok) return authz.response;
  const orgId = authz.org.orgId;
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return fail("not_found", "Contato não encontrado.", 404, { requestId });

  const supabase = await createClient();
  const { data: linhas, error } = await supabase
    .from("messages")
    .select("direction, type, body, media_derived_text, sent_via, created_at")
    .eq("organization_id", orgId)
    .eq("contact_id", id)
    .order("created_at", { ascending: false })
    .limit(MAXIMO_DE_MENSAGENS);
  if (error) return fail("internal_error", "Não foi possível ler a conversa.", 500, { requestId });

  const mensagens = ((linhas ?? []) as MensagemDoResumo[]).reverse();
  const conversa = transcreverConversa(mensagens);
  if (!conversa) {
    return fail("validation_failed", "Ainda não há mensagens com texto para resumir.", 422, { requestId });
  }

  const cerebro = await cerebroDaOrganizacao(createAdminClient(), orgId);
  if ("erro" in cerebro) return fail("validation_failed", cerebro.erro, 422, { requestId });

  let texto: string;
  try {
    texto = await gerarResumoDoCaso(cerebro, conversa);
  } catch (err) {
    logger.error("[resumo-do-caso] falha na IA", { requestId, detalhe: err instanceof Error ? err.message : String(err) });
    return fail("upstream_unavailable", "A IA não respondeu agora. Tente de novo em instantes.", 502, { requestId });
  }

  const resumo: ResumoDoCaso = { texto, gerado_em: new Date().toISOString(), mensagens: mensagens.length };
  try {
    const gravado = await mesclarCamposDoContato(supabase, orgId, id, { [CHAVE_RESUMO_DO_CASO]: resumo });
    if (gravado === null) return fail("not_found", "Contato não encontrado.", 404, { requestId });
  } catch {
    return fail("internal_error", "O resumo foi gerado mas não foi salvo.", 500, { requestId });
  }

  void audit({
    action: "contacts.resumo_do_caso_gerado",
    actorUserId: authz.user.id,
    actorApiTokenId: null,
    organizationId: orgId,
    resourceType: "contact",
    resourceId: id,
    requestId,
    metadata: { contact_id: id, mensagens: mensagens.length },
  });

  return ok(resumo, { requestId });
}
