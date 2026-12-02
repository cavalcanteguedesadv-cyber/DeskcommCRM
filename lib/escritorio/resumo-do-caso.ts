/**
 * O RESUMO DO CASO — o que a pessoa lê antes da reunião.
 *
 * Gerado só quando alguém clica (nunca sozinho: cada resumo é uma chamada de
 * IA e custa crédito). Lê as últimas mensagens do contato em TODAS as
 * conversas, inclusive a transcrição dos áudios, e devolve um texto curto em
 * tópicos fixos. O modelo e a chave são os do agente da organização: a mesma
 * ordem do turno de produção (credencial cadastrada, senão a da instalação).
 */
import { generateText } from "ai";
import type { SupabaseClient } from "@supabase/supabase-js";

import { buildModel, chaveDePlataforma } from "@/lib/ai/runtime/agent";
import { loadCredential } from "@/lib/ai/credentials";

export const MAXIMO_DE_MENSAGENS = 200;
const TETO_POR_MENSAGEM = 1_200;

export interface MensagemDoResumo {
  direction: string;
  type: string;
  body: string | null;
  media_derived_text?: string | null;
  sent_via?: string | null;
  created_at: string;
}

export const INSTRUCOES_DO_RESUMO = `Você é assistente de um escritório de advocacia (Cavalcante & Guedes Advogados Associados).
Leia a conversa de WhatsApp entre o escritório e o cliente e escreva um RESUMO DO CASO para a advogada ler antes da reunião.

Regras:
- Escreva em português, frases curtas, sem travessões.
- Use SOMENTE o que está na conversa. Não invente fatos, datas, valores, leis ou artigos. Se algo não aparece, escreva "não informado".
- Não dê opinião jurídica nem conclua se o cliente tem direito.
- Use exatamente estes tópicos, cada um começando com o título em negrito (**Título:**):

**Cliente:** quem é e como chegou ao escritório (se disse).
**Problema relatado:** o que aconteceu, com as datas e valores que o cliente citou.
**Documentos:** o que já enviou e o que ficou de enviar.
**Combinado com o escritório:** proposta, valores de honorários, reunião marcada, prazos.
**Pendências e próximo passo:** o que falta para avançar.
**Pontos de atenção:** urgências, prazos judiciais, prisão, audiência, risco que o cliente mencionou.`;

/** A conversa em texto, do mais antigo ao mais novo. */
export function transcreverConversa(mensagens: readonly MensagemDoResumo[]): string {
  return mensagens
    .map((m) => {
      const quem = m.direction === "inbound" ? "Cliente" : m.sent_via === "ai" ? "Escritório (assistente)" : "Escritório";
      const quando = m.created_at.slice(0, 16).replace("T", " ");
      let conteudo = (m.body ?? "").trim();
      if (m.type === "audio") {
        const transcricao = (m.media_derived_text ?? "").trim();
        conteudo = transcricao ? `[áudio] ${transcricao}` : "[áudio sem transcrição]";
      } else if (m.type === "image") {
        conteudo = conteudo ? `[imagem] ${conteudo}` : "[imagem]";
      } else if (m.type === "document") {
        conteudo = conteudo ? `[documento] ${conteudo}` : "[documento]";
      } else if (m.type === "video") {
        conteudo = conteudo ? `[vídeo] ${conteudo}` : "[vídeo]";
      }
      if (!conteudo || m.type === "reaction" || m.type === "system") return null;
      return `[${quando}] ${quem}: ${conteudo.slice(0, TETO_POR_MENSAGEM)}`;
    })
    .filter((linha): linha is string => linha !== null)
    .join("\n");
}

type Cerebro = { provider: string; model: string; apiKey: string; baseUrl: string | null };

/** O agente padrão (ou o primeiro publicado) da organização dá o modelo e a chave. */
export async function cerebroDaOrganizacao(
  admin: SupabaseClient,
  orgId: string,
): Promise<Cerebro | { erro: string }> {
  const { data: agentes } = await admin
    .from("ai_agents")
    .select("published_version_id, is_default")
    .eq("organization_id", orgId)
    .is("archived_at", null)
    .not("published_version_id", "is", null)
    .order("is_default", { ascending: false })
    .limit(1);
  const versionId = (agentes?.[0] as { published_version_id?: string } | undefined)?.published_version_id;
  if (!versionId) return { erro: "Nenhum agente de IA publicado nesta organização." };

  const { data: versao } = await admin
    .from("ai_agent_versions")
    .select("provider, model, credential_id")
    .eq("id", versionId)
    .eq("organization_id", orgId)
    .maybeSingle();
  const provider = String((versao as { provider?: string } | null)?.provider ?? "");
  const model = String((versao as { model?: string } | null)?.model ?? "");
  if (!provider || !model) return { erro: "O agente de IA está sem modelo definido." };

  const credentialId = (versao as { credential_id?: string | null }).credential_id ?? null;
  if (credentialId) {
    try {
      const cred = await loadCredential(credentialId, orgId);
      return { provider, model, apiKey: cred.apiKey, baseUrl: cred.baseUrl };
    } catch {
      return { erro: "Não consegui usar a chave de IA cadastrada." };
    }
  }
  const daInstalacao = chaveDePlataforma(provider);
  if (!daInstalacao) return { erro: "Esta instalação não tem chave de IA para o agente." };
  return { provider, model, apiKey: daInstalacao, baseUrl: null };
}

export async function gerarResumoDoCaso(cerebro: Cerebro, conversa: string): Promise<string> {
  const r = await generateText({
    model: buildModel(cerebro.provider, cerebro.apiKey, cerebro.model, cerebro.baseUrl),
    system: INSTRUCOES_DO_RESUMO,
    prompt: `Conversa:\n\n${conversa}`,
    // Resumo é curto por definição; o teto protege o crédito.
    maxOutputTokens: 900,
  });
  return r.text.trim();
}
