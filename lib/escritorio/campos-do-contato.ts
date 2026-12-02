/**
 * Mescla chaves no `custom_fields` do CONTATO sem apagar as outras.
 *
 * O PATCH de contato SUBSTITUI o objeto inteiro; as anotações e o resumo do
 * caso são gravados várias vezes por atendimento e não podem levar junto os
 * campos que outra tela gravou. Ler, mesclar e gravar no servidor, com o
 * cliente do usuário (RLS) e o filtro explícito da organização.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export const CHAVE_ANOTACOES = "anotacoes";
export const CHAVE_RESUMO_DO_CASO = "resumo_do_caso";

export interface ResumoDoCaso {
  texto: string;
  gerado_em: string;
  mensagens: number;
}

export async function lerCamposDoContato(
  supabase: SupabaseClient,
  orgId: string,
  contactId: string,
): Promise<Record<string, unknown> | null> {
  const { data, error } = await supabase
    .from("contacts")
    .select("id, custom_fields, is_anonymized")
    .eq("organization_id", orgId)
    .eq("id", contactId)
    .maybeSingle();
  if (error) throw error;
  if (!data || (data as { is_anonymized?: boolean }).is_anonymized) return null;
  const campos = (data as { custom_fields?: unknown }).custom_fields;
  return campos && typeof campos === "object" && !Array.isArray(campos) ? (campos as Record<string, unknown>) : {};
}

export async function mesclarCamposDoContato(
  supabase: SupabaseClient,
  orgId: string,
  contactId: string,
  patch: Record<string, unknown>,
): Promise<Record<string, unknown> | null> {
  const atuais = await lerCamposDoContato(supabase, orgId, contactId);
  if (atuais === null) return null;
  const novos = { ...atuais, ...patch };
  const { error } = await supabase
    .from("contacts")
    .update({ custom_fields: novos })
    .eq("organization_id", orgId)
    .eq("id", contactId);
  if (error) throw error;
  return novos;
}
