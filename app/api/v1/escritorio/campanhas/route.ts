/**
 * GET  /api/v1/escritorio/campanhas → { campanhas: string[] }
 * POST /api/v1/escritorio/campanhas → { acao: "renomear", de, para }
 *                                    | { acao: "apagar", campanha }
 *                                    | { acao: "mostrar", campanha }
 *
 * Fork Cavalcante & Guedes. A lista que a lateral do Inbox oferece no campo
 * "Campanha / quem indicou": todas as campanhas já gravadas nos negócios da
 * organização, sem repetir grafia (ver `campanhasDistintas`), menos as que
 * alguém apagou da lista.
 *
 * • RENOMEAR troca o nome em TODOS os negócios que usam a campanha (qualquer
 *   grafia dela). Renomear para uma campanha que já existe junta as duas.
 * • APAGAR só tira da lista (`settings.escritorio_campanhas_ocultas`, por chave
 *   sem acento/caixa). Os negócios antigos continuam com o nome, para o
 *   relatório dos meses passados não perder a origem.
 * • MOSTRAR devolve à lista (usado quando alguém cadastra de novo uma apagada).
 *
 * Renomear e apagar exigem `manager`+; mostrar, `agent`+ (quem atende).
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import {
  CHAVE_CAMPANHA,
  campanhasDistintas,
  chaveDaCampanha,
} from "@/lib/escritorio/campos-do-escritorio";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const LOTE = 1000;
const TETO = 20_000;
const CHAVE_OCULTAS = "escritorio_campanhas_ocultas";

type Db = ReturnType<typeof createAdminClient>;

async function lerNegociosComCampanha(db: Db, orgId: string) {
  const linhas: Array<{ id: string; custom_fields: Record<string, unknown> | null }> = [];
  for (let desde = 0; desde < TETO; desde += LOTE) {
    const { data, error } = await db
      .from("crm_leads")
      .select("id, custom_fields")
      .eq("organization_id", orgId)
      .not(`custom_fields->>${CHAVE_CAMPANHA}`, "is", null)
      .order("id", { ascending: true })
      .range(desde, desde + LOTE - 1);
    if (error) return null;
    const lote = (data ?? []) as typeof linhas;
    linhas.push(...lote);
    if (lote.length < LOTE) break;
  }
  return linhas;
}

async function lerSettings(db: Db, orgId: string) {
  const { data, error } = await db.from("organizations").select("settings").eq("id", orgId).maybeSingle();
  if (error || !data) return null;
  return (data.settings as Record<string, unknown> | null) ?? {};
}

function ocultasDe(settings: Record<string, unknown>): string[] {
  const v = settings[CHAVE_OCULTAS];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

async function gravarOcultas(db: Db, orgId: string, settings: Record<string, unknown>, ocultas: string[]) {
  const novo = { ...settings, [CHAVE_OCULTAS]: [...new Set(ocultas)] };
  // CAS do documento inteiro: escrita concorrente não apaga outra configuração.
  const { data, error } = await db
    .from("organizations")
    .update({ settings: novo })
    .eq("id", orgId)
    .filter("settings", "eq", JSON.stringify(settings))
    .select("id")
    .maybeSingle();
  return !error && !!data;
}

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "crm_leads" });
  if (!authz.ok) return authz.response;
  const orgId = authz.org.orgId;
  const db = createAdminClient();

  const [negocios, settings] = await Promise.all([lerNegociosComCampanha(db, orgId), lerSettings(db, orgId)]);
  if (!negocios || !settings) return fail("internal_error", "Não foi possível ler as campanhas.", 500, { requestId });
  const ocultas = new Set(ocultasDe(settings));
  const campanhas = campanhasDistintas(negocios.map((n) => n.custom_fields?.[CHAVE_CAMPANHA])).filter(
    (c) => !ocultas.has(chaveDaCampanha(c)),
  );
  return ok({ campanhas }, { requestId });
}

const nome = z.string().trim().min(1).max(120);
const postSchema = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("renomear"), de: nome, para: nome }),
  z.object({ acao: z.literal("apagar"), campanha: nome }),
  z.object({ acao: z.literal("mostrar"), campanha: nome }),
]);

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();

  const parsed = postSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("validation_failed", "Pedido inválido.", 422, { requestId });
  const pedido = parsed.data;

  const authz = await requireRole(pedido.acao === "mostrar" ? "agent" : "manager", {
    requestId,
    resource: "crm_leads",
  });
  if (!authz.ok) return authz.response;
  const orgId = authz.org.orgId;
  const db = createAdminClient();

  const settings = await lerSettings(db, orgId);
  if (!settings) return fail("internal_error", "Falha ao salvar.", 500, { requestId });

  if (pedido.acao === "apagar" || pedido.acao === "mostrar") {
    const chave = chaveDaCampanha(pedido.campanha);
    const atuais = ocultasDe(settings);
    const ocultas = pedido.acao === "apagar" ? [...atuais, chave] : atuais.filter((c) => c !== chave);
    if (ocultas.length !== atuais.length || pedido.acao === "apagar") {
      if (!(await gravarOcultas(db, orgId, settings, ocultas))) {
        return fail("conflict", "A configuração mudou. Tente de novo.", 409, { requestId });
      }
    }
    if (pedido.acao === "apagar") {
      void audit({
        action: "escritorio.campanha_apagada",
        actorUserId: authz.user.id,
        organizationId: orgId,
        resourceType: "organization",
        resourceId: orgId,
        requestId,
        metadata: { campanha: pedido.campanha },
      });
    }
    return ok({ ok: true }, { requestId });
  }

  // RENOMEAR: troca em todos os negócios que usam a campanha, em qualquer grafia.
  const para = pedido.para.replace(/\s+/g, " ");
  const chaveDe = chaveDaCampanha(pedido.de);
  const negocios = await lerNegociosComCampanha(db, orgId);
  if (!negocios) return fail("internal_error", "Falha ao renomear.", 500, { requestId });
  const alvo = negocios.filter((n) => chaveDaCampanha(n.custom_fields?.[CHAVE_CAMPANHA]) === chaveDe);
  let alterados = 0;
  for (const n of alvo) {
    const { error } = await db
      .from("crm_leads")
      .update({ custom_fields: { ...(n.custom_fields ?? {}), [CHAVE_CAMPANHA]: para } })
      .eq("organization_id", orgId)
      .eq("id", n.id);
    if (!error) alterados += 1;
  }
  // O nome novo não pode ficar escondido por uma exclusão antiga.
  const atuais = ocultasDe(settings);
  const semNovo = atuais.filter((c) => c !== chaveDaCampanha(para));
  if (semNovo.length !== atuais.length) await gravarOcultas(db, orgId, settings, semNovo);

  void audit({
    action: "escritorio.campanha_renomeada",
    actorUserId: authz.user.id,
    organizationId: orgId,
    resourceType: "organization",
    resourceId: orgId,
    requestId,
    metadata: { de: pedido.de, para, negocios: alterados },
  });
  if (alterados < alvo.length) {
    return fail("internal_error", `Renomeei ${alterados} de ${alvo.length} negócios. Tente de novo.`, 500, { requestId });
  }
  return ok({ alterados }, { requestId });
}
