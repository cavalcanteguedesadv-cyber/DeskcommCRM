/**
 * GET /api/v1/escritorio/campanhas → { campanhas: string[] }
 *
 * Fork Cavalcante & Guedes. A lista que a lateral do Inbox oferece no campo
 * "Campanha / quem indicou": todas as campanhas já gravadas nos negócios da
 * organização, sem repetir grafia (ver `campanhasDistintas`). Campanha nova
 * entra na lista assim que é gravada num negócio. Leitura com o cliente do
 * usuário (RLS) e filtro explícito da organização. Viewer+.
 */
import { randomUUID } from "node:crypto";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { campanhasDistintas } from "@/lib/escritorio/campos-do-escritorio";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const LOTE = 1000;
const TETO = 20_000;

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "crm_leads" });
  if (!authz.ok) return authz.response;
  const orgId = authz.org.orgId;
  const supabase = await createClient();

  const valores: unknown[] = [];
  for (let desde = 0; desde < TETO; desde += LOTE) {
    const { data, error } = await supabase
      .from("crm_leads")
      .select("campanha:custom_fields->>campanha")
      .eq("organization_id", orgId)
      .not("custom_fields->>campanha", "is", null)
      .order("id", { ascending: true })
      .range(desde, desde + LOTE - 1);
    if (error) return fail("internal_error", "Não foi possível ler as campanhas.", 500, { requestId });
    const lote = (data ?? []) as Array<{ campanha: unknown }>;
    for (const l of lote) valores.push(l.campanha);
    if (lote.length < LOTE) break;
  }
  return ok({ campanhas: campanhasDistintas(valores) }, { requestId });
}
