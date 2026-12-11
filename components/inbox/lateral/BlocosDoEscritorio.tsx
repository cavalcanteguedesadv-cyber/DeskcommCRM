"use client";
/**
 * OS BLOCOS DO ESCRITÓRIO NA LATERAL DO INBOX.
 *
 * O painel padrão do produto mostra muita coisa que o escritório não usa e
 * esconde o que ele usa o tempo todo. Estes cinco blocos são o atendimento do
 * dia a dia, na ordem em que acontece:
 *
 *  1. FUNIL — a etapa com setas de avançar/voltar, origem e campanha do lead;
 *  2. FOLLOW-UPS — a numeração dos follow-ups manuais (1º, 2º, 3º…) e o
 *     automático da IA, no mesmo lugar;
 *  3. PROPOSTA — honorários, entrada, parcelas e êxito, para não errar o valor
 *     na reunião;
 *  4. ANOTAÇÕES — o bloco de notas do atendimento, salvo sozinho;
 *  5. RESUMO DO CASO — feito pela IA, só quando alguém pede.
 *
 * Funil, follow-ups e proposta são do NEGÓCIO (`crm_leads.custom_fields`,
 * gravado pela mesma rota do quadro, que mescla no servidor). Anotações e
 * resumo são do CONTATO, porque valem para o cliente inteiro.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LoseLeadDialog } from "@/components/kanban/LoseLeadDialog";
import { useT } from "@/hooks/i18n/useT";
import { useEditLead } from "@/hooks/kanban/useUpdateLead";
import { useBulkAction } from "@/hooks/kanban/useBulkAction";
import { apiClient } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import {
  AREAS,
  CHAVE_AREA,
  CHAVE_CAMPANHA,
  CHAVE_FORA_DO_RELATORIO,
  CHAVE_FOLLOWUPS,
  CHAVE_ORIGEM,
  CHAVE_PROPOSTA,
  CHAVE_ULTIMO_FOLLOWUP,
  ORIGENS,
  centavosParaReais,
  chaveDaCampanha,
  lerRetorno,
  mesCurto,
  retornoDeOutroMes,
  lerFollowupsEnviados,
  lerProposta,
  ordinal,
  reaisParaCentavos,
  type PropostaDoNegocio,
} from "@/lib/escritorio/campos-do-escritorio";

export interface NegocioDaLateral {
  id: string;
  title: string;
  status: string;
  pipeline_id: string;
  stage_id?: string;
  value_cents: number | null;
  custom_fields: Record<string, unknown> | null;
  etapas_do_funil?: Array<{ id: string; name: string; is_won: boolean; is_lost: boolean }>;
  motivos_de_perda?: string[];
}

function Titulo({ children, extra }: { children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <h3 className="text-xs font-semibold tracking-wide text-text uppercase">{children}</h3>
      {extra}
    </div>
  );
}

function SemNegocio({ texto }: { texto: string }) {
  return <p className="rounded-md border border-dashed border-border p-2 text-xs text-muted-foreground">{texto}</p>;
}

function dataCurta(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

/* ───────────────────────── 1. FUNIL ───────────────────────── */

const OPCAO_ADICIONAR = "__adicionar__";
const OPCAO_NENHUMA = "__nenhuma__";

// A lista de campanhas é a mesma para todas as conversas: lida uma vez por
// página aberta, e acrescida na hora quando alguém cadastra uma nova.
let campanhasEmCache: string[] | null = null;
let leituraDasCampanhas: Promise<string[]> | null = null;

const ouvintesDasCampanhas = new Set<(l: string[]) => void>();

function lerCampanhas(): Promise<string[]> {
  leituraDasCampanhas ??= apiClient
    .get<{ data: { campanhas: string[] } }>("/api/v1/escritorio/campanhas")
    .then((r) => {
      campanhasEmCache = r.data.campanhas ?? [];
      ouvintesDasCampanhas.forEach((f) => f(campanhasEmCache!));
      return campanhasEmCache;
    })
    .catch(() => {
      leituraDasCampanhas = null;
      return [];
    });
  return leituraDasCampanhas;
}

function useCampanhas() {
  const [lista, setLista] = useState<string[]>(campanhasEmCache ?? []);
  useEffect(() => {
    ouvintesDasCampanhas.add(setLista);
    if (!campanhasEmCache) void lerCampanhas();
    return () => {
      ouvintesDasCampanhas.delete(setLista);
    };
  }, []);
  function acrescentar(c: string) {
    campanhasEmCache = [...(campanhasEmCache ?? lista), c];
    ouvintesDasCampanhas.forEach((f) => f(campanhasEmCache!));
  }
  /** Lê de novo do servidor (depois de renomear ou apagar). */
  function recarregar() {
    campanhasEmCache = null;
    leituraDasCampanhas = null;
    return lerCampanhas();
  }
  return { lista, acrescentar, recarregar };
}

/** Lista para editar o nome ou apagar campanhas. Apagar só tira da lista. */
function GerenciarCampanhas({ lista, onMudou, onFechar }: { lista: string[]; onMudou: () => void; onFechar: () => void }) {
  const t = useT();
  const [editando, setEditando] = useState<string | null>(null);
  const [texto, setTexto] = useState("");
  const [apagando, setApagando] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function enviar(corpo: Record<string, string>, sucesso: string) {
    setOcupado(true);
    try {
      await apiClient.post("/api/v1/escritorio/campanhas", corpo);
      toast.success(sucesso);
      onMudou();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Não foi possível salvar."));
    } finally {
      setOcupado(false);
      setEditando(null);
      setApagando(null);
    }
  }

  return (
    <div className="rounded-md border border-border p-2" data-testid="lateral-campanhas-gerenciar">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[11px] font-medium">{t("Editar ou apagar campanhas")}</span>
        <button type="button" className="text-[11px] text-muted-foreground underline" onClick={onFechar}>
          {t("Fechar")}
        </button>
      </div>
      {lista.length === 0 && <p className="text-[11px] text-muted-foreground">{t("Nenhuma campanha cadastrada.")}</p>}
      <ul className="max-h-56 space-y-1 overflow-y-auto">
        {lista.map((c) => (
          <li key={c} className="flex items-center gap-1 text-xs">
            {editando === c ? (
              <>
                <Input
                  autoFocus
                  value={texto}
                  onChange={(e) => setTexto(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && texto.trim()) void enviar({ acao: "renomear", de: c, para: texto.trim() }, t("Campanha renomeada em todos os leads."));
                    if (e.key === "Escape") setEditando(null);
                  }}
                  className="h-7 text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={ocupado || !texto.trim()}
                  onClick={() => void enviar({ acao: "renomear", de: c, para: texto.trim() }, t("Campanha renomeada em todos os leads."))}
                >
                  {t("Salvar")}
                </Button>
              </>
            ) : apagando === c ? (
              <>
                <span className="flex-1 truncate">{t("Apagar")} “{c}”?</span>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  className="h-7 px-2 text-xs"
                  disabled={ocupado}
                  onClick={() => void enviar({ acao: "apagar", campanha: c }, t("Campanha apagada da lista."))}
                >
                  {t("Sim")}
                </Button>
                <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setApagando(null)}>
                  {t("Não")}
                </Button>
              </>
            ) : (
              <>
                <span className="flex-1 truncate" title={c}>{c}</span>
                <button
                  type="button"
                  className="px-1 text-muted-foreground hover:text-text"
                  title={t("Editar nome")}
                  disabled={ocupado}
                  onClick={() => {
                    setTexto(c);
                    setEditando(c);
                    setApagando(null);
                  }}
                >
                  ✎
                </button>
                <button
                  type="button"
                  className="px-1 text-muted-foreground hover:text-error"
                  title={t("Apagar da lista")}
                  disabled={ocupado}
                  onClick={() => {
                    setApagando(c);
                    setEditando(null);
                  }}
                >
                  🗑
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
        {t("Editar troca o nome em todos os leads. Apagar só tira da lista: os leads antigos continuam com o nome no relatório.")}
      </p>
    </div>
  );
}

export function FunilDoEscritorio({
  negocio,
  somenteLeitura,
  onSalvo,
}: {
  negocio: NegocioDaLateral | null;
  somenteLeitura: boolean;
  onSalvo: () => void;
}) {
  const t = useT();
  const mover = useBulkAction(negocio?.pipeline_id ?? "");
  const editar = useEditLead(negocio?.pipeline_id ?? "");
  const [perdendo, setPerdendo] = useState(false);
  const campos = negocio?.custom_fields ?? {};
  const campanhaAtual = String(campos[CHAVE_CAMPANHA] ?? "").trim();
  const campanhas = useCampanhas();
  const [adicionando, setAdicionando] = useState(false);
  const [novaCampanha, setNovaCampanha] = useState("");
  const [gerenciando, setGerenciando] = useState(false);
  useEffect(() => setAdicionando(false), [negocio?.id]);
  // A grafia gravada neste negócio aparece mesmo se a lista ainda não a tem.
  const opcoesDeCampanha = useMemo(() => {
    const lista = [...campanhas.lista];
    if (campanhaAtual && !lista.some((c) => chaveDaCampanha(c) === chaveDaCampanha(campanhaAtual))) lista.push(campanhaAtual);
    return lista.sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [campanhas.lista, campanhaAtual]);

  if (!negocio) {
    return (
      <section data-testid="lateral-funil">
        <Titulo>{t("Funil")}</Titulo>
        <SemNegocio texto={t("Este contato não está no funil. Use o botão Novo negócio, no bloco do contato, para incluir.")} />
      </section>
    );
  }

  const etapas = negocio.etapas_do_funil ?? [];
  const abertas = etapas.filter((e) => !e.is_won && !e.is_lost);
  const ganho = etapas.find((e) => e.is_won);
  const perda = etapas.find((e) => e.is_lost);
  const atual = etapas.find((e) => e.id === negocio.stage_id);
  const idx = abertas.findIndex((e) => e.id === negocio.stage_id);
  const anterior = idx > 0 ? abertas[idx - 1] : null;
  // Fora das etapas abertas (ganho/perdido): avançar reabre na primeira.
  const proxima = idx >= 0 ? (abertas[idx + 1] ?? null) : (abertas[0] ?? null);
  const ocupado = mover.isPending || editar.isPending;

  async function irPara(stageId: string | undefined) {
    if (!negocio || !stageId || stageId === negocio.stage_id) return;
    if (etapas.find((e) => e.id === stageId)?.is_lost) {
      setPerdendo(true);
      return;
    }
    try {
      await mover.mutateAsync({ action: "move", lead_ids: [negocio.id], params: { stage_id: stageId } });
      onSalvo();
    } catch {
      /* o hook já avisou */
    }
  }

  async function gravarCampos(patch: Record<string, unknown>) {
    if (!negocio) return;
    try {
      await editar.mutateAsync({ leadId: negocio.id, patch: { custom_fields: patch } });
      onSalvo();
    } catch {
      /* o hook já avisou */
    }
  }

  async function salvarNovaCampanha() {
    const texto = novaCampanha.replace(/\s+/g, " ").trim();
    if (!texto) return;
    // Se ela já existe com outra grafia, usa a que já está na lista: é isso que
    // evita "Instagram Orgânico" e "instagram organico" virarem duas campanhas.
    const existente = opcoesDeCampanha.find((c) => chaveDaCampanha(c) === chaveDaCampanha(texto));
    const valor = existente ?? texto;
    await gravarCampos({ [CHAVE_CAMPANHA]: valor });
    if (!existente) {
      campanhas.acrescentar(valor);
      // Se era uma campanha apagada da lista, ela volta a aparecer.
      void apiClient.post("/api/v1/escritorio/campanhas", { acao: "mostrar", campanha: valor }).catch(() => undefined);
    }
    else toast.info(`${t("Essa campanha já existia e foi escolhida:")} ${existente}`);
    setAdicionando(false);
  }

  const retorno = lerRetorno(campos);
  const origem = typeof campos[CHAVE_ORIGEM] === "string" ? (campos[CHAVE_ORIGEM] as string) : "";
  const area = typeof campos[CHAVE_AREA] === "string" ? (campos[CHAVE_AREA] as string) : "";

  return (
    <section data-testid="lateral-funil">
      <Titulo
        extra={
          <Link
            href={`/app/pipelines/${negocio.pipeline_id}?lead=${negocio.id}`}
            className="text-[11px] text-muted-foreground underline"
          >
            {t("Abrir no funil")}
          </Link>
        }
      >
        {t("Funil")}
      </Titulo>

      <div className="rounded-lg border border-border p-2.5">
        <p className="text-center text-sm font-semibold" data-testid="lateral-funil-etapa">
          {atual?.name ?? t("Sem etapa")}
          {negocio.status === "won" && <span className="ml-1 text-xs font-normal text-success">✓</span>}
          {negocio.status === "lost" && <span className="ml-1 text-xs font-normal text-muted-foreground">({t("perdido")})</span>}
        </p>
        {/* A trilha: um traço por etapa aberta, aceso até a atual. */}
        <div className="mt-2 flex gap-1" aria-hidden>
          {abertas.map((e, i) => (
            <span
              key={e.id}
              title={e.name}
              className={cn("h-1.5 flex-1 rounded-full", idx >= 0 && i <= idx ? "bg-accent" : "bg-muted")}
            />
          ))}
        </div>
        <div className="mt-2 flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 flex-1 px-1 text-xs"
            disabled={somenteLeitura || ocupado || !anterior}
            onClick={() => void irPara(anterior?.id)}
            title={anterior ? `${t("Voltar para")} ${anterior.name}` : undefined}
            data-testid="lateral-funil-voltar"
          >
            ← {anterior?.name ?? t("Voltar")}
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-8 flex-1 px-1 text-xs"
            disabled={somenteLeitura || ocupado || !proxima}
            onClick={() => void irPara(proxima?.id)}
            title={proxima ? `${t("Avançar para")} ${proxima.name}` : undefined}
            data-testid="lateral-funil-avancar"
          >
            {proxima?.name ?? t("Avançar")} →
          </Button>
        </div>
        <div className="mt-1.5 flex gap-1.5">
          {ganho && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 flex-1 border border-success/40 text-xs text-success"
              disabled={somenteLeitura || ocupado || negocio.stage_id === ganho.id}
              onClick={() => void irPara(ganho.id)}
            >
              {ganho.name}
            </Button>
          )}
          {perda && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 flex-1 border border-border text-xs"
              disabled={somenteLeitura || ocupado || negocio.stage_id === perda.id}
              onClick={() => setPerdendo(true)}
            >
              {perda.name}
            </Button>
          )}
        </div>
      </div>

      {retorno && (
        <p className="mt-2 rounded-md border border-warning/50 bg-warning/10 p-2 text-[11px] leading-snug" data-testid="lateral-funil-retorno">
          {retornoDeOutroMes(retorno) ? (
            <strong>{t("Lead de outro mês")}</strong>
          ) : (
            <strong>{t("Voltou a escrever")}</strong>
          )}
          {": "}
          {t("primeiro contato em")} {mesCurto(retorno.primeiro_contato_em) || "?"}, {t("voltou em")} {dataCurta(retorno.em)}
          {retorno.estava === "won" ? ` (${t("já era cliente; o card não foi movido")})` : ""}
          {retorno.vezes > 1 ? ` · ${retorno.vezes}ª ${t("volta")}` : ""}
        </p>
      )}

      <div className="mt-2 space-y-2">
        <label className="block text-[11px] font-medium text-muted-foreground" htmlFor={`origem-${negocio.id}`}>
          {t("Origem do lead")}
        </label>
        <Select
          value={origem || undefined}
          onValueChange={(v) => void gravarCampos({ [CHAVE_ORIGEM]: v })}
          disabled={somenteLeitura || ocupado}
        >
          <SelectTrigger id={`origem-${negocio.id}`} className={cn("h-8 w-full text-xs", !origem && "border-warning")}>
            <SelectValue placeholder={t("Escolha de onde veio")} />
          </SelectTrigger>
          <SelectContent>
            {ORIGENS.map((o) => (
              <SelectItem key={o.value} value={o.value} className="text-xs">
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <label className="block text-[11px] font-medium text-muted-foreground" htmlFor={`area-${negocio.id}`}>
          {t("Área do caso")}
        </label>
        <Select
          value={area || undefined}
          onValueChange={(v) => void gravarCampos({ [CHAVE_AREA]: v })}
          disabled={somenteLeitura || ocupado}
        >
          <SelectTrigger id={`area-${negocio.id}`} className={cn("h-8 w-full text-xs", !area && "border-warning")}>
            <SelectValue placeholder={t("Escolha a área")} />
          </SelectTrigger>
          <SelectContent>
            {AREAS.map((a) => (
              <SelectItem key={a.value} value={a.value} className="text-xs">
                {a.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex items-center justify-between">
          <label className="block text-[11px] font-medium text-muted-foreground" htmlFor={`campanha-${negocio.id}`}>
            {t("Campanha / quem indicou")}
          </label>
          {!somenteLeitura && (
            <button
              type="button"
              className="text-[11px] text-muted-foreground underline"
              onClick={() => setGerenciando((v) => !v)}
              data-testid="lateral-campanhas-abrir-gerenciar"
            >
              {t("Editar lista")}
            </button>
          )}
        </div>
        {gerenciando && (
          <GerenciarCampanhas
            lista={campanhas.lista}
            onFechar={() => setGerenciando(false)}
            onMudou={() => {
              void campanhas.recarregar();
              onSalvo();
            }}
          />
        )}
        {adicionando ? (
          <div className="flex gap-1">
            <Input
              id={`campanha-${negocio.id}`}
              autoFocus
              value={novaCampanha}
              onChange={(e) => setNovaCampanha(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void salvarNovaCampanha();
                if (e.key === "Escape") setAdicionando(false);
              }}
              placeholder={t("Nome da campanha nova")}
              className="h-8 text-xs"
            />
            <Button type="button" size="sm" className="h-8 px-2 text-xs" disabled={ocupado || !novaCampanha.trim()} onClick={() => void salvarNovaCampanha()}>
              {t("Salvar")}
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => setAdicionando(false)}>
              ✕
            </Button>
          </div>
        ) : (
          <Select
            value={campanhaAtual || undefined}
            onValueChange={(v) => {
              if (v === OPCAO_ADICIONAR) {
                setNovaCampanha("");
                setAdicionando(true);
                return;
              }
              void gravarCampos({ [CHAVE_CAMPANHA]: v === OPCAO_NENHUMA ? "" : v });
            }}
            disabled={somenteLeitura || ocupado}
          >
            <SelectTrigger id={`campanha-${negocio.id}`} className="h-8 w-full text-xs">
              <SelectValue placeholder={t("Escolha a campanha")} />
            </SelectTrigger>
            <SelectContent>
              {opcoesDeCampanha.map((c) => (
                <SelectItem key={c} value={c} className="text-xs">
                  {c}
                </SelectItem>
              ))}
              {campanhaAtual && (
                <SelectItem value={OPCAO_NENHUMA} className="text-xs text-muted-foreground">
                  {t("Sem campanha")}
                </SelectItem>
              )}
              <SelectItem value={OPCAO_ADICIONAR} className="text-xs font-medium text-accent">
                + {t("Adicionar campanha nova")}
              </SelectItem>
            </SelectContent>
          </Select>
        )}
        <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <input
            type="checkbox"
            checked={campos[CHAVE_FORA_DO_RELATORIO] === true}
            disabled={somenteLeitura || ocupado}
            onChange={(e) => void gravarCampos({ [CHAVE_FORA_DO_RELATORIO]: e.target.checked })}
          />
          {t("Não contar no relatório de leads")}
        </label>
      </div>

      <LoseLeadDialog
        open={perdendo}
        onOpenChange={setPerdendo}
        leadId={negocio.id}
        leadLabel={negocio.title}
        pipelineId={negocio.pipeline_id}
        onPerdido={onSalvo}
        motivos={negocio.motivos_de_perda}
      />
    </section>
  );
}

/* ───────────────────────── 2. FOLLOW-UPS ───────────────────────── */

export function FollowUpsDoEscritorio({
  negocio,
  somenteLeitura,
  onSalvo,
  automatico,
}: {
  negocio: NegocioDaLateral | null;
  somenteLeitura: boolean;
  onSalvo: () => void;
  /** O bloco do follow-up automático da IA (`FollowupDoContato`). */
  automatico: ReactNode;
}) {
  const t = useT();
  const editar = useEditLead(negocio?.pipeline_id ?? "");
  const enviados = lerFollowupsEnviados(negocio?.custom_fields);
  const ultimo = negocio?.custom_fields?.[CHAVE_ULTIMO_FOLLOWUP] as string | undefined;

  async function mudar(novo: number) {
    if (!negocio) return;
    const valor = Math.max(0, novo);
    try {
      await editar.mutateAsync({
        leadId: negocio.id,
        patch: {
          custom_fields: {
            [CHAVE_FOLLOWUPS]: valor,
            // Só o AVANÇO marca a data: voltar o número é correção, não envio.
            ...(valor > enviados ? { [CHAVE_ULTIMO_FOLLOWUP]: new Date().toISOString() } : {}),
          },
        },
      });
      if (valor > enviados) toast.success(t("{n} follow-up marcado como enviado.").replace("{n}", ordinal(valor)));
      onSalvo();
    } catch {
      /* o hook já avisou */
    }
  }

  return (
    <section data-testid="lateral-followups">
      <Titulo>{t("Follow-ups")}</Titulo>
      {!negocio ? (
        <SemNegocio texto={t("A numeração dos follow-ups fica no negócio. Inclua o contato no funil para usar.")} />
      ) : (
        <div className="rounded-lg border border-border p-2.5">
          <div className="flex items-center gap-1" aria-hidden>
            {[1, 2, 3, 4, 5].map((n) => (
              <span
                key={n}
                className={cn(
                  "flex h-6 flex-1 items-center justify-center rounded-md text-[11px] font-semibold tabular-nums",
                  n <= enviados ? "bg-accent text-accent-foreground" : n === enviados + 1 ? "border border-accent text-accent" : "bg-muted text-muted-foreground",
                )}
              >
                {ordinal(n)}
              </span>
            ))}
          </div>
          <p className="mt-2 text-xs" data-testid="lateral-followups-status">
            {enviados === 0
              ? t("Nenhum follow-up enviado ainda.")
              : t("Último enviado: {n}").replace("{n}", ordinal(enviados))}
            {ultimo && <span className="text-muted-foreground"> · {dataCurta(ultimo)}</span>}
          </p>
          <div className="mt-2 flex gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 px-2 text-xs"
              disabled={somenteLeitura || editar.isPending || enviados === 0}
              onClick={() => void mudar(enviados - 1)}
              title={t("Voltar a numeração")}
              aria-label={t("Voltar a numeração")}
            >
              ←
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-8 flex-1 text-xs"
              disabled={somenteLeitura || editar.isPending}
              onClick={() => void mudar(enviados + 1)}
              data-testid="lateral-followups-marcar"
            >
              {t("Enviei o {n} follow-up").replace("{n}", ordinal(enviados + 1))}
            </Button>
          </div>
        </div>
      )}
      <div className="mt-2">{automatico}</div>
    </section>
  );
}

/* ───────────────────────── 3. PROPOSTA ───────────────────────── */

export function PropostaDoEscritorio({
  negocio,
  somenteLeitura,
  onSalvo,
}: {
  negocio: NegocioDaLateral | null;
  somenteLeitura: boolean;
  onSalvo: () => void;
}) {
  const t = useT();
  const editar = useEditLead(negocio?.pipeline_id ?? "");
  const salva = useMemo(() => lerProposta(negocio?.custom_fields), [negocio?.custom_fields]);
  const temProposta = Object.values(salva).some((v) => v !== null && v !== undefined && v !== "");
  const [editando, setEditando] = useState(false);
  const [f, setF] = useState(() => paraFormulario(salva, negocio?.value_cents ?? null));

  useEffect(() => {
    setEditando(false);
    setF(paraFormulario(lerProposta(negocio?.custom_fields), negocio?.value_cents ?? null));
  }, [negocio?.id, negocio?.custom_fields, negocio?.value_cents]);

  if (!negocio) {
    return (
      <section data-testid="lateral-proposta">
        <Titulo>{t("Proposta")}</Titulo>
        <SemNegocio texto={t("A proposta fica no negócio. Inclua o contato no funil para anotar.")} />
      </section>
    );
  }

  async function salvar() {
    if (!negocio) return;
    const proposta: PropostaDoNegocio = {
      total_cents: reaisParaCentavos(f.total),
      entrada_cents: reaisParaCentavos(f.entrada),
      parcelas: f.parcelas.trim() ? Math.max(0, Math.floor(Number(f.parcelas))) || null : null,
      parcela_cents: reaisParaCentavos(f.parcela),
      exito_percentual: f.exito.trim() ? Number(f.exito.replace(",", ".")) || null : null,
      data: f.data || null,
      observacoes: f.observacoes.trim() || null,
    };
    try {
      await editar.mutateAsync({
        leadId: negocio.id,
        patch: {
          custom_fields: { [CHAVE_PROPOSTA]: proposta },
          // O total vira o VALOR do negócio: é ele que soma no funil e no relatório.
          ...(proposta.total_cents !== null ? { value_cents: proposta.total_cents } : {}),
        },
      });
      toast.success(t("Proposta salva."));
      setEditando(false);
      onSalvo();
    } catch {
      /* o hook já avisou */
    }
  }

  const campo = (rotulo: string, chave: keyof typeof f, props: Record<string, unknown> = {}) => (
    <label className="block">
      <span className="text-[11px] font-medium text-muted-foreground">{rotulo}</span>
      <Input
        value={f[chave]}
        onChange={(e) => setF((d) => ({ ...d, [chave]: e.target.value }))}
        className="mt-0.5 h-8 text-xs"
        {...props}
      />
    </label>
  );

  return (
    <section data-testid="lateral-proposta">
      <Titulo
        extra={
          !editando && !somenteLeitura ? (
            <button type="button" className="text-[11px] text-muted-foreground underline" onClick={() => setEditando(true)}>
              {temProposta ? t("Editar") : t("Anotar proposta")}
            </button>
          ) : null
        }
      >
        {t("Proposta")}
      </Titulo>

      {editando ? (
        <div className="space-y-2 rounded-lg border border-border p-2.5">
          {campo(t("Honorários totais (R$)"), "total", { inputMode: "decimal", placeholder: "0,00" })}
          <div className="grid grid-cols-2 gap-2">
            {campo(t("Entrada (R$)"), "entrada", { inputMode: "decimal", placeholder: "0,00" })}
            {campo(t("Êxito (%)"), "exito", { inputMode: "decimal", placeholder: "Ex.: 30" })}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {campo(t("Parcelas (quantidade)"), "parcelas", { inputMode: "numeric", placeholder: "Ex.: 5" })}
            {campo(t("Valor da parcela (R$)"), "parcela", { inputMode: "decimal", placeholder: "0,00" })}
          </div>
          {campo(t("Data da proposta"), "data", { type: "date" })}
          <label className="block">
            <span className="text-[11px] font-medium text-muted-foreground">{t("Observações")}</span>
            <textarea
              value={f.observacoes}
              onChange={(e) => setF((d) => ({ ...d, observacoes: e.target.value }))}
              rows={3}
              spellCheck
              lang="pt-BR"
              className="mt-0.5 w-full resize-y rounded-md border border-input bg-background px-2 py-1.5 text-xs focus:ring-1 focus:ring-ring focus:outline-hidden"
              placeholder={t("Ex.: desconto à vista, inclui recurso, custas por conta do cliente")}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setEditando(false)}>
              {t("Cancelar")}
            </Button>
            <Button size="sm" className="h-7 text-xs" onClick={() => void salvar()} disabled={editar.isPending}>
              {editar.isPending ? t("Salvando…") : t("Salvar proposta")}
            </Button>
          </div>
        </div>
      ) : temProposta ? (
        <dl className="space-y-1 rounded-lg border border-border p-2.5 text-xs" data-testid="lateral-proposta-resumo">
          {salva.total_cents != null && (
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">{t("Honorários")}</dt>
              <dd className="text-sm font-semibold">R$ {centavosParaReais(salva.total_cents)}</dd>
            </div>
          )}
          {salva.entrada_cents != null && (
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">{t("Entrada")}</dt>
              <dd>R$ {centavosParaReais(salva.entrada_cents)}</dd>
            </div>
          )}
          {salva.parcelas != null && (
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">{t("Parcelas")}</dt>
              <dd>
                {salva.parcelas}x{salva.parcela_cents != null ? ` R$ ${centavosParaReais(salva.parcela_cents)}` : ""}
              </dd>
            </div>
          )}
          {salva.exito_percentual != null && (
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">{t("Êxito")}</dt>
              <dd>{salva.exito_percentual}%</dd>
            </div>
          )}
          {salva.data && (
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">{t("Passada em")}</dt>
              <dd>{salva.data.split("-").reverse().join("/")}</dd>
            </div>
          )}
          {salva.observacoes && <p className="border-t border-border pt-1 whitespace-pre-wrap wrap-anywhere">{salva.observacoes}</p>}
        </dl>
      ) : (
        <SemNegocio texto={t("Nenhuma proposta anotada.")} />
      )}
    </section>
  );
}

function paraFormulario(p: PropostaDoNegocio, valorDoNegocio: number | null) {
  return {
    total: centavosParaReais(p.total_cents ?? valorDoNegocio),
    entrada: centavosParaReais(p.entrada_cents),
    parcelas: p.parcelas != null ? String(p.parcelas) : "",
    parcela: centavosParaReais(p.parcela_cents),
    exito: p.exito_percentual != null ? String(p.exito_percentual).replace(".", ",") : "",
    data: p.data ?? "",
    observacoes: p.observacoes ?? "",
  };
}

/* ───────────────────────── 4. ANOTAÇÕES / 5. RESUMO ───────────────────────── */

interface PainelDoContato {
  anotacoes: string;
  resumo_do_caso: { texto: string; gerado_em: string; mensagens: number } | null;
}

function usePainelDoContato(contactId: string | null) {
  const [dados, setDados] = useState<PainelDoContato | null>(null);
  const [erro, setErro] = useState(false);
  useEffect(() => {
    setDados(null);
    setErro(false);
    if (!contactId) return;
    let cancelado = false;
    apiClient
      .get<{ data: PainelDoContato }>(`/api/v1/contacts/${contactId}/painel-do-escritorio`)
      .then((r) => {
        if (!cancelado) setDados(r.data);
      })
      .catch(() => {
        if (!cancelado) setErro(true);
      });
    return () => {
      cancelado = true;
    };
  }, [contactId]);
  return { dados, setDados, erro };
}

export function AnotacoesDoEscritorio({ contactId, somenteLeitura }: { contactId: string | null; somenteLeitura: boolean }) {
  const t = useT();
  const { dados, erro } = usePainelDoContato(contactId);
  const [texto, setTexto] = useState("");
  const [estado, setEstado] = useState<"parado" | "salvando" | "salvo" | "erro">("parado");
  const [salvoEm, setSalvoEm] = useState<string | null>(null);
  const ultimoGravado = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const contatoDoTexto = useRef<string | null>(null);
  const textoAtual = useRef(texto);
  useEffect(() => {
    textoAtual.current = texto;
  }, [texto]);

  useEffect(() => {
    if (dados) {
      setTexto(dados.anotacoes ?? "");
      ultimoGravado.current = dados.anotacoes ?? "";
      contatoDoTexto.current = contactId;
      setEstado("parado");
    }
  }, [dados, contactId]);

  async function gravar(valor: string, alvo: string | null) {
    if (!alvo || valor === ultimoGravado.current) return;
    setEstado("salvando");
    try {
      await apiClient.patch(`/api/v1/contacts/${alvo}/painel-do-escritorio`, { anotacoes: valor });
      ultimoGravado.current = valor;
      setEstado("salvo");
      setSalvoEm(new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
    } catch {
      setEstado("erro");
    }
  }

  // Salva sozinho 1,2s depois de parar de digitar; e salva o que ficou ao trocar
  // de conversa (o efeito de limpeza grava no contato DO TEXTO, não no novo).
  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => {
    const alvo = contatoDoTexto.current;
    return () => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
        void gravar(textoAtual.current, alvo);
      }
    };
  }, [contactId]);
  if (!contactId) return null;

  return (
    <section data-testid="lateral-anotacoes">
      <Titulo
        extra={
          <span className="text-[11px] text-muted-foreground" aria-live="polite">
            {estado === "salvando" ? t("Salvando…") : estado === "salvo" ? `${t("Salvo")} ${salvoEm ?? ""}` : estado === "erro" ? t("Não salvou") : ""}
          </span>
        }
      >
        {t("Anotações")}
      </Titulo>
      {erro ? (
        <p className="text-xs text-muted-foreground">{t("Não consegui carregar as anotações.")}</p>
      ) : (
        <textarea
          value={texto}
          onChange={(e) => {
            const valor = e.target.value;
            setTexto(valor);
            if (timer.current) clearTimeout(timer.current);
            const alvo = contatoDoTexto.current;
            timer.current = setTimeout(() => {
              timer.current = null;
              void gravar(valor, alvo);
            }, 1200);
          }}
          onBlur={() => {
            if (timer.current) {
              clearTimeout(timer.current);
              timer.current = null;
            }
            void gravar(texto, contatoDoTexto.current);
          }}
          disabled={somenteLeitura || dados === null}
          rows={7}
          spellCheck
          lang="pt-BR"
          placeholder={dados === null ? t("Carregando…") : t("Anote aqui o que o cliente contar durante a conversa. Salva sozinho.")}
          className="w-full resize-y rounded-lg border border-input bg-amber-50/40 px-2.5 py-2 text-xs leading-relaxed focus:ring-1 focus:ring-ring focus:outline-hidden dark:bg-transparent"
          data-testid="lateral-anotacoes-campo"
        />
      )}
    </section>
  );
}

/** `**Título:** texto` vira título em negrito; o resto é texto puro. */
function TextoDoResumo({ texto }: { texto: string }) {
  return (
    <div className="space-y-1.5 text-xs leading-relaxed">
      {texto.split(/\n+/).map((linha, i) => {
        const partes = linha.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
        return (
          <p key={i}>
            {partes.map((p, j) =>
              p.startsWith("**") && p.endsWith("**") ? (
                <strong key={j} className="font-semibold">
                  {p.slice(2, -2)}
                </strong>
              ) : (
                <span key={j}>{p}</span>
              ),
            )}
          </p>
        );
      })}
    </div>
  );
}

export function ResumoDoCasoDoEscritorio({ contactId, somenteLeitura }: { contactId: string | null; somenteLeitura: boolean }) {
  const t = useT();
  const { dados, setDados, erro } = usePainelDoContato(contactId);
  const [gerando, setGerando] = useState(false);
  const [aberto, setAberto] = useState(true);

  if (!contactId) return null;
  const resumo = dados?.resumo_do_caso ?? null;

  async function gerar() {
    if (!contactId) return;
    setGerando(true);
    try {
      const r = await apiClient.post<{ data: NonNullable<PainelDoContato["resumo_do_caso"]> }>(
        `/api/v1/contacts/${contactId}/resumo-do-caso`,
        {},
      );
      setDados((d) => ({ anotacoes: d?.anotacoes ?? "", resumo_do_caso: r.data }));
      setAberto(true);
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : t("Não foi possível gerar o resumo agora."));
    } finally {
      setGerando(false);
    }
  }

  return (
    <section data-testid="lateral-resumo">
      <Titulo
        extra={
          resumo ? (
            <button type="button" className="text-[11px] text-muted-foreground underline" onClick={() => setAberto((v) => !v)}>
              {aberto ? t("Recolher") : t("Mostrar")}
            </button>
          ) : null
        }
      >
        {t("Resumo do caso")}
      </Titulo>
      {erro && <p className="text-xs text-muted-foreground">{t("Não consegui carregar o resumo.")}</p>}
      {resumo && aberto && (
        <div className="rounded-lg border border-border p-2.5">
          <TextoDoResumo texto={resumo.texto} />
          <p className="mt-2 text-[11px] text-muted-foreground">
            {t("Gerado em {data}, a partir de {n} mensagens.")
              .replace("{data}", dataCurta(resumo.gerado_em))
              .replace("{n}", String(resumo.mensagens))}
          </p>
        </div>
      )}
      {!somenteLeitura && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="mt-2 h-8 w-full text-xs"
          disabled={gerando || dados === null}
          onClick={() => void gerar()}
          data-testid="lateral-resumo-gerar"
        >
          {gerando ? t("Lendo a conversa…") : resumo ? t("Atualizar resumo com as mensagens novas") : t("Gerar resumo do caso com IA")}
        </Button>
      )}
      {!resumo && !gerando && (
        <p className="mt-1 text-[11px] text-muted-foreground">
          {t("A IA lê a conversa (inclusive os áudios transcritos) e monta o resumo. Usa um pouco de crédito de IA a cada clique.")}
        </p>
      )}
    </section>
  );
}
