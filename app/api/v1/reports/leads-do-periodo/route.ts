/**
 * GET /api/v1/reports/leads-do-periodo?inicio=AAAA-MM-DD&fim=AAAA-MM-DD[&pipeline_id=]
 *
 * O relatório quinzenal/mensal de leads do escritório: quantos entraram, de
 * onde vieram (origem e campanha), de que estado (UF pelo DDD), em que etapa
 * estão, quantos fecharam e por que os outros não fecharam. A conta é pura e
 * está documentada em `lib/escritorio/relatorio-de-leads.ts`.
 *
 * Datas no fuso de Brasília (o escritório). Leitura com o cliente do usuário
 * (RLS) e filtro explícito da organização. Viewer+ (é só leitura).
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { createClient } from "@/lib/supabase/server";
import {
  faltaCampoHerdavel,
  herdarDoMesmoContato,
  montarRelatorio,
  type LinhaDoRelatorio,
  type NegocioDoMesmoContato,
} from "@/lib/escritorio/relatorio-de-leads";

export const dynamic = "force-dynamic";

const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const querySchema = z.object({ inicio: dia, fim: dia, pipeline_id: z.string().uuid().optional() });

const COLUNAS =
  "id, title, status, stage_id, value_cents, lost_reason, source, tags, custom_fields, created_at, closed_at, contact_id, contato:contacts(name, phone_number, tags)";
const LOTE = 1000;
const TETO = 20_000;

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "crm_leads" });
  if (!authz.ok) return authz.response;
  const orgId = authz.org.orgId;

  const parsed = querySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success || parsed.data.inicio > parsed.data.fim) {
    return fail("validation_failed", "Período inválido.", 422, { requestId });
  }
  const { inicio, fim, pipeline_id } = parsed.data;
  // Brasília é UTC-3 o ano inteiro desde 2019 (sem horário de verão).
  const de = `${inicio}T00:00:00-03:00`;
  const ate = `${fim}T23:59:59.999-03:00`;

  const supabase = await createClient();

  async function lerTodos(coluna: "created_at" | "closed_at", soGanhos: boolean): Promise<LinhaDoRelatorio[] | null> {
    const linhas: LinhaDoRelatorio[] = [];
    for (let desde = 0; desde < TETO; desde += LOTE) {
      let q = supabase
        .from("crm_leads")
        .select(COLUNAS)
        .eq("organization_id", orgId)
        .gte(coluna, de)
        .lte(coluna, ate)
        .order(coluna, { ascending: true })
        .range(desde, desde + LOTE - 1);
      if (pipeline_id) q = q.eq("pipeline_id", pipeline_id);
      if (soGanhos) q = q.eq("status", "won");
      const { data, error } = await q;
      if (error) return null;
      const lote = (data ?? []) as unknown as LinhaDoRelatorio[];
      linhas.push(...lote);
      if (lote.length < LOTE) break;
    }
    return linhas;
  }

  const [criados, ganhos, etapas] = await Promise.all([
    lerTodos("created_at", false),
    lerTodos("closed_at", true),
    supabase.from("crm_stages").select("id, name").eq("organization_id", orgId),
  ]);
  if (!criados || !ganhos || etapas.error) {
    return fail("internal_error", "Não foi possível montar o relatório.", 500, { requestId });
  }

  // O negócio sem origem/campanha/área herda de outro negócio do MESMO contato
  // (ver `herdarDoMesmoContato`). Falha nesta leitura não derruba o relatório:
  // ele sai como antes, só sem a herança.
  const contatos = [
    ...new Set(
      [...criados, ...ganhos].filter(faltaCampoHerdavel).map((l) => l.contact_id).filter((c): c is string => !!c),
    ),
  ];
  const irmaos: NegocioDoMesmoContato[] = [];
  for (let i = 0; i < contatos.length; i += 200) {
    const { data, error } = await supabase
      .from("crm_leads")
      .select("id, contact_id, custom_fields, updated_at")
      .eq("organization_id", orgId)
      .in("contact_id", contatos.slice(i, i + 200));
    if (error) break;
    irmaos.push(...((data ?? []) as unknown as NegocioDoMesmoContato[]));
  }

  const nomes = Object.fromEntries(((etapas.data ?? []) as Array<{ id: string; name: string }>).map((e) => [e.id, e.name]));
  return ok(
    montarRelatorio({ inicio, fim }, herdarDoMesmoContato(criados, irmaos), herdarDoMesmoContato(ganhos, irmaos), nomes),
    { requestId },
  );
}
