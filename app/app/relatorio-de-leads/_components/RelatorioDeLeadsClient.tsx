"use client";
/**
 * A tela do relatório de leads: escolhe o período (quinzena, mês ou datas
 * livres), mostra os números e baixa a planilha. A conta é do servidor
 * (`/api/v1/reports/leads-do-periodo`), que a faz em `lib/escritorio/relatorio-de-leads.ts`.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import {
  periodosProntos,
  relatorioEmCsv,
  TAGS_FORA_DO_RELATORIO,
  type Contagem,
  type RelatorioDeLeads,
} from "@/lib/escritorio/relatorio-de-leads";

const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBr = (iso: string) => iso.split("-").reverse().join("/");

export function RelatorioDeLeadsClient() {
  const t = useT();
  const prontos = useMemo(() => periodosProntos(new Date()), []);
  const [escolha, setEscolha] = useState<string>("quinzena-atual");
  const [livre, setLivre] = useState({ inicio: prontos[2]!.inicio, fim: prontos[2]!.fim });
  const periodo = escolha === "livre" ? livre : (prontos.find((p) => p.id === escolha) ?? prontos[0]!);

  const q = useQuery({
    queryKey: ["relatorio-de-leads", periodo.inicio, periodo.fim],
    queryFn: () =>
      apiClient.get<{ data: RelatorioDeLeads }>(
        `/api/v1/reports/leads-do-periodo?inicio=${periodo.inicio}&fim=${periodo.fim}`,
      ),
    select: (r) => r.data,
  });
  const r = q.data;

  function baixar() {
    if (!r) return;
    const blob = new Blob([relatorioEmCsv(r)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `leads_${periodo.inicio}_a_${periodo.fim}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-wrap items-end gap-2">
        {prontos.map((p) => (
          <Button
            key={p.id}
            size="sm"
            variant={escolha === p.id ? "default" : "outline"}
            onClick={() => setEscolha(p.id)}
            title={`${dataBr(p.inicio)} a ${dataBr(p.fim)}`}
          >
            {t(p.rotulo)}
          </Button>
        ))}
        <Button size="sm" variant={escolha === "livre" ? "default" : "outline"} onClick={() => setEscolha("livre")}>
          {t("Escolher datas")}
        </Button>
        {escolha === "livre" && (
          <div className="flex items-center gap-1.5">
            <Input type="date" className="h-8 w-40" value={livre.inicio} onChange={(e) => setLivre((l) => ({ ...l, inicio: e.target.value }))} />
            <span className="text-xs text-muted-foreground">{t("até")}</span>
            <Input type="date" className="h-8 w-40" value={livre.fim} onChange={(e) => setLivre((l) => ({ ...l, fim: e.target.value }))} />
          </div>
        )}
        <div className="ml-auto">
          <Button size="sm" variant="outline" onClick={baixar} disabled={!r || r.linhas.length === 0}>
            {t("Baixar planilha (Excel)")}
          </Button>
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        {t("Período: {inicio} a {fim}.").replace("{inicio}", dataBr(periodo.inicio)).replace("{fim}", dataBr(periodo.fim))}{" "}
        {t("Contatos com as etiquetas {tags} ficam fora da conta.").replace("{tags}", TAGS_FORA_DO_RELATORIO.slice(0, 3).join(", "))}
      </p>

      {q.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : q.isError || !r ? (
        <Card className="p-4 text-sm">{t("Não foi possível montar o relatório.")}</Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Indicador rotulo={t("Leads que entraram")} valor={String(r.entraram)} />
            <Indicador rotulo={t("Fecharam")} valor={String(r.fechou)} destaque />
            <Indicador rotulo={t("Não fecharam")} valor={String(r.nao_fechou)} />
            <Indicador rotulo={t("Em aberto")} valor={String(r.em_aberto)} />
            <Indicador rotulo={t("Conversão")} valor={`${r.conversao.toLocaleString("pt-BR")}%`} />
            <Indicador
              rotulo={t("Contratos fechados no período")}
              valor={String(r.contratos_no_periodo)}
              detalhe={r.valor_contratos_no_periodo_cents ? brl(r.valor_contratos_no_periodo_cents) : undefined}
            />
          </div>

          {r.sem_origem > 0 && (
            <p className="rounded-md border border-warning bg-warning-bg/40 p-2 text-xs">
              {t("{n} lead(s) sem origem informada. Preencha a origem no bloco Funil da conversa para o relatório ficar completo.").replace(
                "{n}",
                String(r.sem_origem),
              )}
            </p>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <TabelaDeContagem titulo={t("Por origem")} linhas={r.por_origem} total={r.entraram} />
            <TabelaDeContagem titulo={t("Por estado (DDD)")} linhas={r.por_uf} total={r.entraram} />
            <TabelaDeContagem titulo={t("Por campanha / indicação")} linhas={r.por_campanha} total={r.entraram} />
            <div className="space-y-4">
              <ListaSimples titulo={t("Etapa atual dos leads")} linhas={r.por_etapa} total={r.entraram} />
              <ListaSimples titulo={t("Motivos de não fechar")} linhas={r.motivos_de_perda} total={r.nao_fechou} />
            </div>
          </div>

          <Card className="overflow-x-auto p-0">
            <h2 className="border-b border-border px-4 py-2 text-sm font-semibold">{t("Leads do período")}</h2>
            <table className="w-full text-xs">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">{t("Data")}</th>
                  <th className="px-3 py-2 font-medium">{t("Nome")}</th>
                  <th className="px-3 py-2 font-medium">{t("UF")}</th>
                  <th className="px-3 py-2 font-medium">{t("Origem")}</th>
                  <th className="px-3 py-2 font-medium">{t("Campanha")}</th>
                  <th className="px-3 py-2 font-medium">{t("Etapa")}</th>
                  <th className="px-3 py-2 font-medium">{t("Situação")}</th>
                </tr>
              </thead>
              <tbody>
                {r.linhas.map((l, i) => (
                  <tr key={i} className="border-t border-border">
                    <td className="px-3 py-1.5 tabular-nums">{dataBr(l.data.slice(0, 10))}</td>
                    <td className="px-3 py-1.5">{l.nome}</td>
                    <td className="px-3 py-1.5">{l.uf}</td>
                    <td className={cn("px-3 py-1.5", l.origem.startsWith("Sem") && "text-muted-foreground")}>{l.origem}</td>
                    <td className="px-3 py-1.5">{l.campanha}</td>
                    <td className="px-3 py-1.5">{l.etapa}</td>
                    <td className="px-3 py-1.5">{l.situacao}</td>
                  </tr>
                ))}
                {r.linhas.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">{t("Nenhum lead neste período.")}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </div>
  );
}

function Indicador({ rotulo, valor, detalhe, destaque }: { rotulo: string; valor: string; detalhe?: string; destaque?: boolean }) {
  return (
    <Card className={cn("p-3", destaque && "border-accent")}>
      <p className="text-[11px] text-muted-foreground">{rotulo}</p>
      <p className="text-2xl font-semibold tabular-nums">{valor}</p>
      {detalhe && <p className="text-xs text-muted-foreground">{detalhe}</p>}
    </Card>
  );
}

function TabelaDeContagem({ titulo, linhas, total }: { titulo: string; linhas: Contagem[]; total: number }) {
  const t = useT();
  return (
    <Card className="p-0">
      <h2 className="border-b border-border px-4 py-2 text-sm font-semibold">{titulo}</h2>
      <table className="w-full text-xs">
        <thead className="text-left text-muted-foreground">
          <tr>
            <th className="px-3 py-1.5 font-medium" />
            <th className="px-2 py-1.5 text-right font-medium">{t("Leads")}</th>
            <th className="px-2 py-1.5 text-right font-medium">{t("Fecharam")}</th>
            <th className="px-2 py-1.5 text-right font-medium">{t("Não")}</th>
            <th className="px-2 py-1.5 text-right font-medium">{t("Conv.")}</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={l.chave} className="border-t border-border">
              <td className="px-3 py-1.5">
                <div>{l.chave}</div>
                <div className="mt-1 h-1 rounded-full bg-muted">
                  <div className="h-1 rounded-full bg-accent" style={{ width: `${total ? (l.total / total) * 100 : 0}%` }} />
                </div>
              </td>
              <td className="px-2 py-1.5 text-right tabular-nums">{l.total}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{l.fechou}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{l.nao_fechou}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">
                {l.total ? `${Math.round((l.fechou / l.total) * 100)}%` : "–"}
              </td>
            </tr>
          ))}
          {linhas.length === 0 && (
            <tr>
              <td colSpan={5} className="px-3 py-4 text-center text-muted-foreground">{t("Sem dados.")}</td>
            </tr>
          )}
        </tbody>
      </table>
    </Card>
  );
}

function ListaSimples({ titulo, linhas, total }: { titulo: string; linhas: Array<{ chave: string; total: number }>; total: number }) {
  const t = useT();
  return (
    <Card className="p-0">
      <h2 className="border-b border-border px-4 py-2 text-sm font-semibold">{titulo}</h2>
      <ul className="text-xs">
        {linhas.map((l) => (
          <li key={l.chave} className="flex items-center justify-between gap-2 border-t border-border px-3 py-1.5 first:border-t-0">
            <span>{l.chave}</span>
            <span className="tabular-nums">
              {l.total}
              <span className="ml-1 text-muted-foreground">({total ? Math.round((l.total / total) * 100) : 0}%)</span>
            </span>
          </li>
        ))}
        {linhas.length === 0 && <li className="px-3 py-4 text-center text-muted-foreground">{t("Sem dados.")}</li>}
      </ul>
    </Card>
  );
}
