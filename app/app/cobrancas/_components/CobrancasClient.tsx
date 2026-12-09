"use client";
/**
 * A tela de Cobranças (fork Cavalcante & Guedes). Lê a fila do dia
 * (`/api/v1/escritorio/cobrancas`), deixa conferir e ajustar o texto, e envia
 * pela MESMA rota do Inbox: abre (ou cria) a conversa pelo telefone, manda o
 * texto e só então marca como enviado na planilha. "Enviar todas" vai uma por
 * uma, com uma pausa entre elas, para não parecer disparo em massa.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api/client";
import {
  ROTULO_DA_ETAPA,
  textoParaEnviar,
  type FilaDoDia,
  type LinhaDaCobranca,
} from "@/lib/escritorio/cobranca";

const PAUSA_ENTRE_ENVIOS_MS = 4000;
const dataBr = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10).split("-").reverse().join("/") : iso);
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

function mensagemDeErro(err: unknown): string {
  return err instanceof Error && err.message ? err.message : "Não foi possível concluir.";
}

async function enviarUma(l: LinhaDaCobranca, texto: string): Promise<void> {
  if (!l.telefone) throw new Error(`${l.cliente || "Cliente"} está sem telefone no Controle financeiro.`);
  const conversa = await apiClient.post<{ data: { conversation_id: string } }>(
    "/api/v1/conversations/open-with-contact",
    { phone_number: l.telefone, name: l.cliente || undefined },
  );
  const conversationId = conversa.data?.conversation_id;
  if (!conversationId) throw new Error("Não foi possível abrir a conversa.");
  await apiClient.post("/api/v1/messages", { conversation_id: conversationId, type: "text", body: textoParaEnviar(texto) });
  await apiClient.post("/api/v1/escritorio/cobrancas", { ids: [l.id], status: "enviado" });
}

export function CobrancasClient() {
  const qc = useQueryClient();
  const [editados, setEditados] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [confirmarTodas, setConfirmarTodas] = useState(false);
  const [progresso, setProgresso] = useState<{ feitos: number; total: number } | null>(null);

  const q = useQuery({
    queryKey: ["escritorio-cobrancas"],
    queryFn: () => apiClient.get<{ data: FilaDoDia }>("/api/v1/escritorio/cobrancas"),
  });
  const fila = q.data?.data;
  const texto = (l: LinhaDaCobranca) => editados[l.id] ?? l.mensagem;
  const recarregar = () => qc.invalidateQueries({ queryKey: ["escritorio-cobrancas"] });

  async function enviar(l: LinhaDaCobranca) {
    setOcupado(l.id);
    try {
      await enviarUma(l, texto(l));
      toast.success(`Mensagem enviada para ${l.cliente}.`);
      await recarregar();
    } catch (err) {
      toast.error(mensagemDeErro(err));
    } finally {
      setOcupado(null);
    }
  }

  async function ignorar(l: LinhaDaCobranca) {
    setOcupado(l.id);
    try {
      await apiClient.post("/api/v1/escritorio/cobrancas", { ids: [l.id], status: "ignorado" });
      toast.success("Lembrete retirado da fila.");
      await recarregar();
    } catch (err) {
      toast.error(mensagemDeErro(err));
    } finally {
      setOcupado(null);
    }
  }

  async function enviarTodas() {
    const lista = fila?.paraEnviar ?? [];
    setConfirmarTodas(false);
    setOcupado("todas");
    setProgresso({ feitos: 0, total: lista.length });
    const falhas: string[] = [];
    for (let i = 0; i < lista.length; i++) {
      const l = lista[i]!;
      try {
        await enviarUma(l, texto(l));
      } catch (err) {
        falhas.push(`${l.cliente}: ${mensagemDeErro(err)}`);
      }
      setProgresso({ feitos: i + 1, total: lista.length });
      if (i < lista.length - 1) await esperar(PAUSA_ENTRE_ENVIOS_MS);
    }
    setOcupado(null);
    setProgresso(null);
    const ok = lista.length - falhas.length;
    if (ok) toast.success(`${ok} ${ok === 1 ? "mensagem enviada" : "mensagens enviadas"}.`);
    falhas.forEach((f) => toast.error(f));
    await recarregar();
  }

  if (q.isLoading) return <Skeleton className="h-40 w-full" />;
  if (q.isError) {
    return (
      <Card className="p-4 text-sm">
        <p>{mensagemDeErro(q.error)}</p>
        <Button className="mt-3" variant="outline" size="sm" onClick={() => q.refetch()}>
          Tentar de novo
        </Button>
      </Card>
    );
  }
  if (!fila) return null;

  return (
    <div className="flex flex-col gap-6 pb-10">
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <div className="flex-1 text-sm">
          <b>{fila.paraEnviar.length}</b>{" "}
          {fila.paraEnviar.length === 1 ? "lembrete para enviar hoje" : "lembretes para enviar hoje"} ({dataBr(fila.hoje)}).
          <span className="block text-xs text-muted-foreground">
            A fila é atualizada sempre que o Controle financeiro é aberto no Sistema. Quem já pagou sai da fila depois que o pagamento é lançado lá.
          </span>
        </div>
        <Button variant="outline" size="sm" disabled={!!ocupado} onClick={() => q.refetch()}>
          Atualizar
        </Button>
        {fila.paraEnviar.length > 0 &&
          (confirmarTodas ? (
            <span className="flex items-center gap-2 text-sm">
              Enviar {fila.paraEnviar.length} agora?
              <Button size="sm" onClick={enviarTodas}>
                Sim, enviar
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmarTodas(false)}>
                Cancelar
              </Button>
            </span>
          ) : (
            <Button size="sm" disabled={!!ocupado} onClick={() => setConfirmarTodas(true)}>
              {progresso ? `Enviando ${progresso.feitos}/${progresso.total}...` : "Enviar todas"}
            </Button>
          ))}
      </Card>

      {fila.paraEnviar.length === 0 && (
        <p className="text-sm text-muted-foreground">Nenhum lembrete para hoje. Tudo em dia.</p>
      )}

      {fila.paraEnviar.map((l) => (
        <Card key={l.id} className="flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <b>{l.cliente}</b>
            <span className="text-xs text-muted-foreground">{ROTULO_DA_ETAPA[l.etapa] ?? l.etapa}</span>
            <span className="text-xs text-muted-foreground">
              {l.valor} · vencimento {dataBr(l.vencimento)}
            </span>
            {!l.telefone && <span className="text-xs text-red-600">sem telefone no Controle financeiro</span>}
          </div>
          <Textarea
            rows={8}
            value={texto(l)}
            onChange={(e) => setEditados((m) => ({ ...m, [l.id]: e.target.value }))}
          />
          <div className="flex gap-2">
            <Button size="sm" disabled={!!ocupado || !l.telefone} onClick={() => enviar(l)}>
              {ocupado === l.id ? "Enviando..." : "Enviar"}
            </Button>
            <Button size="sm" variant="ghost" disabled={!!ocupado} onClick={() => ignorar(l)}>
              Não enviar
            </Button>
          </div>
        </Card>
      ))}

      {fila.proximas.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Próximos 7 dias</h2>
          {fila.proximas.map((l) => (
            <div key={l.id} className="text-sm text-muted-foreground">
              {dataBr(l.data_envio)} · {l.cliente} · {ROTULO_DA_ETAPA[l.etapa] ?? l.etapa} · {l.valor}
            </div>
          ))}
        </section>
      )}

      {fila.feitas.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Enviadas nos últimos dias</h2>
          {fila.feitas.map((l) => (
            <div key={l.id} className="text-sm text-muted-foreground">
              {dataBr(l.enviado_em)} · {l.cliente} · {ROTULO_DA_ETAPA[l.etapa] ?? l.etapa} ·{" "}
              {l.status === "ignorado" ? "não enviada" : "enviada"}
              {l.enviado_por ? ` por ${l.enviado_por}` : ""}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
