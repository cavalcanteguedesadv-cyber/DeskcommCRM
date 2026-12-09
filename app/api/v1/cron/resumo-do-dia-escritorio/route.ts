/**
 * O RESUMO DO DIA DO ESCRITÓRIO (fork Cavalcante & Guedes): uma vez por dia,
 * pelo scheduler (23h UTC = 20h de São Paulo). Ver `lib/escritorio/resumo-do-dia.ts`.
 *
 * Sem `ESCRITORIO_RESUMOS_URL` sai na hora, sem auditar. `?dia=AAAA-MM-DD`
 * refaz um dia passado (mesma autorização do cron): a planilha regrava pela
 * chave dia+contato, então repetir não duplica.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { env } from "@/lib/env";
import { janelaDoDia, rodadaDoResumoDoDia, type RodadaDoResumo } from "@/lib/escritorio/resumo-do-dia";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function handle(req: NextRequest) {
  const requestId = randomUUID();
  if (!autorizaCron(req)) return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });

  const url = env.ESCRITORIO_RESUMOS_URL.trim();
  if (!url) return ok({ pulado: "sem_planilha" }, { requestId });
  const segredo = env.ESCRITORIO_RESUMOS_SEGREDO.trim();

  const janela = janelaDoDia(new Date(), req.nextUrl.searchParams.get("dia"));
  const admin = createAdminClient();
  const { data: orgs } = await admin.from("organizations").select("id").limit(50);

  const rodadas: (RodadaDoResumo & { organizacao: string })[] = [];
  for (const o of (orgs ?? []) as { id: string }[]) {
    try {
      const r = await rodadaDoResumoDoDia(admin, o.id, janela, { url, segredo });
      rodadas.push({ ...r, organizacao: o.id });
      if (r.enviados > 0) {
        await audit({
          action: "escritorio.resumo_do_dia_enviado",
          actorUserId: null,
          bypassedRls: true,
          organizationId: o.id,
          resourceType: "contact",
          requestId,
          metadata: { dia: r.dia, clientes: r.clientes, enviados: r.enviados, falhas: r.falhas },
        });
      }
      if (r.erro) logger.warn("escritorio.resumo_do_dia_erro", { organizacao: o.id, erro: r.erro });
    } catch (err) {
      logger.error("escritorio.resumo_do_dia_falhou", { organizacao: o.id, detalhe: err instanceof Error ? err.message : String(err) });
    }
  }
  return ok({ dia: janela.dia, rodadas }, { requestId });
}

export const GET = handle;
export const POST = handle;
