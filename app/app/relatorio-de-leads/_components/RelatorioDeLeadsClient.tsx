"use client";
/**
 * A tela do relatório de leads: escolhe o período (quinzena, mês ou datas
 * livres), filtra por origem, estado, área e situação, mostra os números e
 * gera o PDF ou a planilha. O servidor lê os leads do período
 * (`/api/v1/reports/leads-do-periodo`); os filtros cortam as linhas aqui e a
 * conta é refeita pela MESMA `agregar` do servidor.
 */
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import {
  SITUACAO,
  TAGS_FORA_DO_RELATORIO,
  agregar,
  campanhasDas,
  diaEmBrasilia,
  filtrarLinhas,
  periodosProntos,
  relatorioEmCsv,
  relatorioEmHtml,
  telefoneBr,
  type Contagem,
  type FiltrosDoRelatorio,
  type RelatorioDeLeads,
} from "@/lib/escritorio/relatorio-de-leads";

const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const valoresDe = (lista: Contagem[]) => lista.map((c) => c.chave);

export function RelatorioDeLeadsClient() {
  const t = useT();
  const { activeOrg } = useAuth();
  const prontos = useMemo(() => periodosProntos(new Date()), []);
  const [escolha, setEscolha] = useState<string>("quinzena-atual");
  const [livre, setLivre] = useState({ inicio: prontos[2]!.inicio, fim: prontos[2]!.fim });
  const [filtros, setFiltros] = useState<FiltrosDoRelatorio>({});
  // Para a agência (Vkron): sem nome e telefone de cliente. Ligado por padrão:
  // a agência mede a campanha e não precisa saber quem é o cliente (LGPD).
  const [semDadosPessoais, setSemDadosPessoais] = useState(true);
  const [mostrarTirados, setMostrarTirados] = useState(false);
  const [mexendo, setMexendo] = useState<string | null>(null);
  const qc = useQueryClient();
  const periodo = escolha === "livre" ? livre : (prontos.find((p) => p.id === escolha) ?? prontos[0]!);

  const q = useQuery({
    queryKey: ["relatorio-de-leads", periodo.inicio, periodo.fim],
    queryFn: () =>
      apiClient.get<{ data: RelatorioDeLeads }>(
        `/api/v1/reports/leads-do-periodo?inicio=${periodo.inicio}&fim=${periodo.fim}`,
      ),
    select: (r) => r.data,
  });
  const cheio = q.data;

  const linhas = useMemo(() => (cheio ? filtrarLinhas(cheio.linhas, filtros) : []), [cheio, filtros]);
  const ganhos = useMemo(() => (cheio ? filtrarLinhas(cheio.ganhos, filtros) : []), [cheio, filtros]);
  const linhasDaLista = useMemo(
    () => (cheio ? filtrarLinhas(cheio.linhas, filtros, mostrarTirados) : []),
    [cheio, filtros, mostrarTirados],
  );
  const tirados = cheio ? cheio.linhas.filter((l) => l.excluido).length : 0;

  async function tirarOuDevolver(id: string, tirar: boolean) {
    setMexendo(id);
    try {
      await apiClient.patch(`/api/v1/leads/${id}`, { custom_fields: { fora_do_relatorio: tirar } });
      await qc.invalidateQueries({ queryKey: ["relatorio-de-leads"] });
      toast.success(tirar ? t("Lead tirado do relatório.") : t("Lead devolvido ao relatório."));
    } catch {
      toast.error(t("Não foi possível alterar este lead."));
    } finally {
      setMexendo(null);
    }
  }
  const r = useMemo(() => (cheio ? agregar(linhas, ganhos) : null), [cheio, linhas, ganhos]);
  const filtrando = Object.values(filtros).some(Boolean);

  function baixarPlanilha() {
    if (!r) return;
    const blob = new Blob([relatorioEmCsv(linhas, semDadosPessoais)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `leads_${periodo.inicio}_a_${periodo.fim}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function gerarPdf() {
    if (!r) return;
    const janela = window.open("", "_blank");
    if (!janela) {
      toast.error(t("O navegador bloqueou a janela do PDF. Libere pop-ups para este site e tente de novo."));
      return;
    }
    janela.document.open();
    janela.document.write(relatorioEmHtml(r, periodo, filtros, linhas, activeOrg?.name ?? "", semDadosPessoais));
    janela.document.close();
    janela.focus();
    // Dá tempo de a página desenhar antes da caixa de impressão.
    setTimeout(() => janela.print(), 400);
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
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label
            className="flex items-center gap-1.5 text-xs"
            title={t("Marcado: o PDF e a planilha saem sem nome e telefone. Desmarcado: saem com nome e telefone.")}
          >
            <input type="checkbox" checked={semDadosPessoais} onChange={(e) => setSemDadosPessoais(e.target.checked)} />
            {t("Sem nomes e telefones (para a agência)")}
          </label>
          <Button size="sm" onClick={gerarPdf} disabled={!r || r.entraram === 0} data-testid="relatorio-gerar-pdf">
            {t("Gerar PDF")}
          </Button>
          <Button size="sm" variant="outline" onClick={baixarPlanilha} disabled={!r || r.entraram === 0}>
            {t("Baixar planilha (Excel)")}
          </Button>
        </div>
      </div>

      {cheio && (
        <Card className="flex flex-wrap items-end gap-3 p-3" data-testid="relatorio-filtros">
          <Filtro rotulo={t("Origem")} valor={filtros.origem} opcoes={valoresDe(cheio.por_origem)} onChange={(v) => setFiltros((f) => ({ ...f, origem: v }))} />
          <Filtro
            rotulo={t("Campanha / indicação")}
            valor={filtros.campanha}
            opcoes={campanhasDas(cheio.linhas)}
            onChange={(v) => setFiltros((f) => ({ ...f, campanha: v }))}
          />
          <Filtro rotulo={t("Estado (DDD)")} valor={filtros.uf} opcoes={valoresDe(cheio.por_uf)} onChange={(v) => setFiltros((f) => ({ ...f, uf: v }))} />
          <Filtro rotulo={t("Área do caso")} valor={filtros.area} opcoes={valoresDe(cheio.por_area)} onChange={(v) => setFiltros((f) => ({ ...f, area: v }))} />
          <Filtro
            rotulo={t("Situação")}
            valor={filtros.status}
            opcoes={Object.keys(SITUACAO)}
            rotuloDaOpcao={(v) => (v === "open" ? t("Em aberto") : v === "won" ? t("Fechou") : t("Não fechou"))}
            onChange={(v) => setFiltros((f) => ({ ...f, status: v }))}
          />
          {filtrando && (
            <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setFiltros({})}>
              {t("Limpar filtros")}
            </Button>
          )}
          {tirados > 0 && (
            <label className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
              <input type="checkbox" checked={mostrarTirados} onChange={(e) => setMostrarTirados(e.target.checked)} />
              {t("Mostrar os {n} tirados do relatório").replace("{n}", String(tirados))}
            </label>
          )}
        </Card>
      )}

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
            <p className="rounded-md border border-warning p-2 text-xs">
              {t("{n} lead(s) sem origem informada. Preencha a origem no bloco Funil da conversa para o relatório ficar completo.").replace(
                "{n}",
                String(r.sem_origem),
              )}
            </p>
          )}

          <LeadsPorDia dias={r.por_dia} />

          <div className="grid gap-4 lg:grid-cols-2">
            <TabelaDeContagem titulo={t("Por origem")} linhas={r.por_origem} total={r.entraram} onEscolher={(v) => setFiltros((f) => ({ ...f, origem: v }))} />
            <TabelaDeContagem titulo={t("Por área do caso")} linhas={r.por_area} total={r.entraram} onEscolher={(v) => setFiltros((f) => ({ ...f, area: v }))} />
            <TabelaDeContagem titulo={t("Por estado (DDD)")} linhas={r.por_uf} total={r.entraram} onEscolher={(v) => setFiltros((f) => ({ ...f, uf: v }))} />
            <TabelaDeContagem titulo={t("Por campanha / indicação")} linhas={r.por_campanha} total={r.entraram} />
            <ListaSimples titulo={t("Etapa atual dos leads")} linhas={r.por_etapa} total={r.entraram} />
            <ListaSimples titulo={t("Motivos de não fechar")} linhas={r.motivos_de_perda} total={r.nao_fechou} />
          </div>

          <Card className="overflow-x-auto p-0">
            <h2 className="border-b border-border px-4 py-2 text-sm font-semibold">
              {t("Leads do período")} ({linhas.length})
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                {t("Use o botão Tirar para deixar um contato fora da conta (telefone nosso, parceiro, teste).")}
              </span>
            </h2>
            <table className="w-full text-xs">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">{t("Data")}</th>
                  <th className="px-3 py-2 font-medium">{t("Nome")}</th>
                  <th className="px-3 py-2 font-medium">{t("Telefone")}</th>
                  <th className="px-3 py-2 font-medium">{t("UF")}</th>
                  <th className="px-3 py-2 font-medium">{t("Origem")}</th>
                  <th className="px-3 py-2 font-medium">{t("Campanha")}</th>
                  <th className="px-3 py-2 font-medium">{t("Área")}</th>
                  <th className="px-3 py-2 font-medium">{t("Etapa")}</th>
                  <th className="px-3 py-2 font-medium">{t("Situação")}</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {linhasDaLista.map((l) => (
                  <tr key={l.id} className={cn("border-t border-border", l.excluido && "opacity-50 line-through")}>
                    <td className="px-3 py-1.5 tabular-nums">{dataBr(diaEmBrasilia(l.data))}</td>
                    <td className="px-3 py-1.5">{l.nome}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">{telefoneBr(l.telefone)}</td>
                    <td className="px-3 py-1.5">{l.uf}</td>
                    <td className={cn("px-3 py-1.5", l.origem.startsWith("Sem") && "text-muted-foreground")}>{l.origem}</td>
                    <td className="px-3 py-1.5">{l.campanha}</td>
                    <td className={cn("px-3 py-1.5", l.area.startsWith("Área não") && "text-muted-foreground")}>{l.area}</td>
                    <td className="px-3 py-1.5">{l.etapa}</td>
                    <td className="px-3 py-1.5">{l.situacao}</td>
                    <td className="px-3 py-1.5 text-right no-underline">
                      <button
                        type="button"
                        className="text-[11px] text-muted-foreground underline hover:text-foreground disabled:opacity-50"
                        disabled={mexendo === l.id}
                        onClick={() => void tirarOuDevolver(l.id, !l.excluido)}
                      >
                        {l.excluido ? t("Devolver") : t("Tirar")}
                      </button>
                    </td>
                  </tr>
                ))}
                {linhasDaLista.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-3 py-6 text-center text-muted-foreground">{t("Nenhum lead neste período.")}</td>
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

function Filtro({
  rotulo,
  valor,
  opcoes,
  onChange,
  rotuloDaOpcao,
}: {
  rotulo: string;
  valor: string | undefined;
  opcoes: string[];
  onChange: (v: string | undefined) => void;
  rotuloDaOpcao?: (v: string) => string;
}) {
  const t = useT();
  return (
    <label className="flex flex-col gap-1 text-[11px] font-medium text-muted-foreground">
      {rotulo}
      <select
        className="h-8 min-w-40 rounded-md border border-input bg-background px-2 text-xs text-foreground"
        value={valor ?? ""}
        onChange={(e) => onChange(e.target.value || undefined)}
      >
        <option value="">{t("Todos")}</option>
        {opcoes.map((o) => (
          <option key={o} value={o}>
            {rotuloDaOpcao ? rotuloDaOpcao(o) : o}
          </option>
        ))}
      </select>
    </label>
  );
}

function LeadsPorDia({ dias }: { dias: Array<{ chave: string; total: number }> }) {
  const t = useT();
  if (dias.length === 0) return null;
  const max = Math.max(1, ...dias.map((d) => d.total));
  return (
    <Card className="p-3">
      <h2 className="mb-2 text-sm font-semibold">{t("Leads por dia")}</h2>
      <div className="flex h-32 items-end gap-1">
        {dias.map((d) => (
          <div key={d.chave} className="flex min-w-0 flex-1 flex-col items-center justify-end" title={`${dataBr(d.chave)}: ${d.total}`}>
            <span className="text-[10px] tabular-nums text-muted-foreground">{d.total}</span>
            <span className="w-3/4 rounded-t-sm bg-accent" style={{ height: `${(d.total / max) * 88}px` }} />
            <span className="mt-1 text-[9px] text-muted-foreground">{`${d.chave.slice(8, 10)}/${d.chave.slice(5, 7)}`}</span>
          </div>
        ))}
      </div>
    </Card>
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

function TabelaDeContagem({
  titulo,
  linhas,
  total,
  onEscolher,
}: {
  titulo: string;
  linhas: Contagem[];
  total: number;
  onEscolher?: (chave: string) => void;
}) {
  const t = useT();
  return (
    <Card className="p-0">
      <h2 className="border-b border-border px-4 py-2 text-sm font-semibold">{titulo}</h2>
      <table className="w-full text-xs">
        <thead className="text-left text-muted-foreground">
          <tr>
            <th className="px-3 py-1.5 font-medium" />
            <th className="px-2 py-1.5 text-right font-medium">{t("Leads")}</th>
            <th className="px-2 py-1.5 text-right font-medium">%</th>
            <th className="px-2 py-1.5 text-right font-medium">{t("Fecharam")}</th>
            <th className="px-2 py-1.5 text-right font-medium">{t("Não")}</th>
            <th className="px-2 py-1.5 text-right font-medium">{t("Conv.")}</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={l.chave} className="border-t border-border">
              <td className="px-3 py-1.5">
                {onEscolher ? (
                  <button type="button" className="text-left hover:underline" onClick={() => onEscolher(l.chave)} title={t("Filtrar por este item")}>
                    {l.chave}
                  </button>
                ) : (
                  <div>{l.chave}</div>
                )}
                <div className="mt-1 h-1 rounded-full bg-muted">
                  <div className="h-1 rounded-full bg-accent" style={{ width: `${total ? (l.total / total) * 100 : 0}%` }} />
                </div>
              </td>
              <td className="px-2 py-1.5 text-right tabular-nums">{l.total}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{total ? Math.round((l.total / total) * 100) : 0}%</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{l.fechou}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{l.nao_fechou}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">
                {l.total ? `${Math.round((l.fechou / l.total) * 100)}%` : "–"}
              </td>
            </tr>
          ))}
          {linhas.length === 0 && (
            <tr>
              <td colSpan={6} className="px-3 py-4 text-center text-muted-foreground">{t("Sem dados.")}</td>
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
