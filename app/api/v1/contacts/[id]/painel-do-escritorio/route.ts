/**
 * GET   /api/v1/contacts/[id]/painel-do-escritorio — anotações e resumo do caso
 * PATCH /api/v1/contacts/[id]/painel-do-escritorio — grava as anotações
 *
 * O bloco de anotações da lateral do Inbox: o que quem atende vai escrevendo
 * durante a conversa ("trabalha de carteira assinada desde 2019", "mandou o
 * contracheque"). Mora no `custom_fields` do contato, mesclado no servidor
 * (`lib/escritorio/campos-do-contato.ts`) para não apagar outros campos.
 *
 * Agent+ (viewer só lê). organization_id vem da sessão, nunca do corpo.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createClient } from "@/lib/supabase/server";
import {
  CHAVE_ANOTACOES,
  CHAVE_RESUMO_DO_CASO,
  lerCamposDoContato,
  mesclarCamposDoContato,
} from "@/lib/escritorio/campos-do-contato";

export const dynamic = "force-dynamic";

const idSchema = z.string().uuid();
const patchSchema = z.object({ anotacoes: z.string().max(20_000) });

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "contacts" });
  if (!authz.ok) return authz.response;
  const { id } = await ctx.params;
  if (!idSchema.safeParse(id).success) return fail("not_found", "Contato não encontrado.", 404, { requestId });

  try {
    const campos = await lerCamposDoContato(await createClient(), authz.org.orgId, id);
    if (campos === null) return fail("not_found", "Contato não encontrado.", 404, { requestId });
    return ok(
      {
        anotacoes: typeof campos[CHAVE_ANOTACOES] === "string" ? campos[CHAVE_ANOTACOES] : "",
        resumo_do_caso: campos[CHAVE_RESUMO_DO_CASO] ?? null,
      },
      { requestId },
    );
  } catch {
    return fail("internal_error", "Não foi possível ler o painel do contato.", 500, { requestId });
  }
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "contacts" });
  if (!authz.ok) return authz.response;
  const { id } = await ctx.params;
  if (!idSchema.safeParse(id).success) return fail("not_found", "Contato não encontrado.", 404, { requestId });

  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("validation_failed", "Anotação inválida.", 422, { requestId });

  try {
    const novos = await mesclarCamposDoContato(await createClient(), authz.org.orgId, id, {
      [CHAVE_ANOTACOES]: parsed.data.anotacoes,
    });
    if (novos === null) return fail("not_found", "Contato não encontrado.", 404, { requestId });
  } catch {
    return fail("internal_error", "Não foi possível salvar a anotação.", 500, { requestId });
  }

  void audit({
    action: "contacts.anotacoes_atualizadas",
    actorUserId: authz.user.id,
    actorApiTokenId: null,
    organizationId: authz.org.orgId,
    resourceType: "contact",
    resourceId: id,
    requestId,
    // O TEXTO não entra: anotação de atendimento é dado pessoal do cliente.
    metadata: { contact_id: id, tamanho: parsed.data.anotacoes.length },
  });

  return ok({ anotacoes: parsed.data.anotacoes }, { requestId });
}
