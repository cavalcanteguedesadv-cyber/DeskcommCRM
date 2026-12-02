/**
 * "NÃO FECHOU" ENCERRA A CONVERSA JUNTO.
 *
 * No escritório, marcar o negócio como perdido é o fim do atendimento: o lead
 * não fechou, e a conversa aberta dele só ocupa a fila de "Em aberto". Antes
 * eram dois gestos (perder no funil, depois fechar no Inbox), e o segundo era
 * esquecido. Aqui o fechamento passa pela MESMA rota do botão "Encerrar" do
 * Inbox (`POST /conversations/:id/close`), com as mesmas regras de controle e
 * auditoria. Uma conversa que a pessoa não pode fechar (de outro atendente)
 * fica como está, e a contagem diz isso.
 */
import { apiClient } from "@/lib/api/client";

interface ConversaAberta {
  id: string;
}

export async function encerrarConversasDoContato(
  contactId: string,
): Promise<{ fechadas: number; falharam: number }> {
  const r = await apiClient.get<{ data: ConversaAberta[] }>(
    `/api/v1/conversations?contact_id=${encodeURIComponent(contactId)}&exclude_finished=true&limit=20`,
  );
  let fechadas = 0;
  let falharam = 0;
  for (const c of r.data ?? []) {
    try {
      await apiClient.post(`/api/v1/conversations/${c.id}/close`, {});
      fechadas += 1;
    } catch {
      falharam += 1;
    }
  }
  return { fechadas, falharam };
}
