/**
 * GET  /api/v1/escritorio/cobrancas  → a fila de cobrança do dia (planilha ponte).
 * POST /api/v1/escritorio/cobrancas  → { ids, status: "enviado" | "ignorado" }
 *
 * Fork Cavalcante & Guedes. Ver `lib/escritorio/cobranca.ts`. A tela envia a
 * mensagem pela rota normal de mensagens e só depois marca aqui. Ler e marcar
 * exigem `agent`+, o mesmo papel de quem responde no Inbox.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { env } from "@/lib/env";
import { chamarPlanilha, filaDoDia, hojeNoEscritorio, lerLinhas } from "@/lib/escritorio/cobranca";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

function destino() {
  return { url: env.ESCRITORIO_RESUMOS_URL.trim(), segredo: env.ESCRITORIO_RESUMOS_SEGREDO.trim() };
}

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "escritorio_cobrancas" });
  if (!authz.ok) return authz.response;
  const { url, segredo } = destino();
  if (!url) return fail("not_configured", "A planilha ponte não está configurada no servidor.", 503, { requestId });
  try {
    const r = await chamarPlanilha<{ ok: boolean; linhas?: unknown }>(url, { segredo, acao: "cobListar" });
    return ok(filaDoDia(lerLinhas(r.linhas), hojeNoEscritorio()), { requestId });
  } catch (err) {
    const detalhe = err instanceof Error ? err.message : String(err);
    logger.warn("escritorio.cobrancas_ler_falhou", { detalhe });
    return fail("upstream_error", `Não consegui ler a fila de cobrança: ${detalhe}.`, 502, { requestId });
  }
}

const marcarSchema = z.object({
  ids: z.array(z.string().min(1).max(200)).min(1).max(200),
  status: z.enum(["enviado", "ignorado"]),
});

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "escritorio_cobrancas" });
  if (!authz.ok) return authz.response;
  const parsed = marcarSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("validation_failed", "Pedido inválido.", 422, { requestId });
  const { url, segredo } = destino();
  if (!url) return fail("not_configured", "A planilha ponte não está configurada no servidor.", 503, { requestId });
  try {
    const r = await chamarPlanilha<{ ok: boolean; marcadas?: number }>(url, {
      segredo,
      acao: "cobMarcar",
      ids: parsed.data.ids,
      status: parsed.data.status,
      por: authz.user.full_name || authz.user.email,
    });
    return ok({ marcadas: r.marcadas ?? 0 }, { requestId });
  } catch (err) {
    const detalhe = err instanceof Error ? err.message : String(err);
    logger.warn("escritorio.cobrancas_marcar_falhou", { detalhe });
    return fail("upstream_error", `A mensagem saiu, mas não consegui marcar na planilha: ${detalhe}.`, 502, { requestId });
  }
}
