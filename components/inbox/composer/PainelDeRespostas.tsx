"use client";
/**
 * O PAINEL DE RESPOSTAS RÁPIDAS — aberto no CENTRO da conversa.
 *
 * A barra de pílulas e o menu do `/` mostram só o TÍTULO de cada resposta, e o
 * texto inteiro só aparece depois de cair no campo. Quem atende com dezenas de
 * modelos (entrada, triagem, prova social, follow-up) precisa LER antes de
 * escolher, e precisa corrigir o modelo sem sair da conversa. Este painel faz
 * as duas coisas: lista com busca e grupos à esquerda, o texto completo (com o
 * nome do cliente já preenchido) à direita, e um "Editar" que grava no mesmo
 * cadastro de Respostas rápidas.
 *
 * Usar NÃO envia nada: entrega a resposta ao MESMO `onUsar` da barra e do `/`
 * (o `applyTemplate` do compositor) — o texto cai no campo, editável.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/hooks/i18n/useT";
import {
  CHAVE_DOS_TEMPLATES,
  type GrupoDeRespostas,
  type MessageTemplate,
} from "@/hooks/inbox/useMessageTemplates";
import { apiClient } from "@/lib/api/client";
import { interpolateTemplate, type TemplateContact } from "@/lib/inbox/template-vars";
import { grupoDaResposta } from "@/lib/templates/grupos";
import { cn } from "@/lib/utils";
import { filtrarRespostas } from "@/lib/inbox/filtrar-respostas";

const TODAS = "__todas__";
const SEM_GRUPO = "__sem_grupo__";

interface Props {
  open: boolean;
  onOpenChange: (aberto: boolean) => void;
  templates: MessageTemplate[];
  grupos: GrupoDeRespostas[];
  contato: TemplateContact;
  onUsar: (template: MessageTemplate) => void;
}

export function PainelDeRespostas({ open, onOpenChange, templates, grupos, contato, onUsar }: Props) {
  const t = useT();
  const qc = useQueryClient();
  const [busca, setBusca] = useState("");
  const [grupoAtivo, setGrupoAtivo] = useState<string>(TODAS);
  const [selecionadaId, setSelecionadaId] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState({ title: "", body: "" });
  const [salvando, setSalvando] = useState(false);
  const buscaRef = useRef<HTMLInputElement>(null);

  // Abrir sempre do zero: a busca de ontem não pode esconder a resposta de hoje.
  useEffect(() => {
    if (!open) return;
    setBusca("");
    setGrupoAtivo(TODAS);
    setEditando(false);
    requestAnimationFrame(() => buscaRef.current?.focus());
  }, [open]);

  const gruposOrdenados = useMemo(
    () => [...grupos].sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0)),
    [grupos],
  );

  const visiveis = useMemo(() => {
    // A busca ATRAVESSA os grupos (mesma régua do `/`): digitar ignora o grupo.
    const filtradas = filtrarRespostas(templates, busca, grupos);
    if (busca.trim() || grupoAtivo === TODAS) return filtradas;
    if (grupoAtivo === SEM_GRUPO) return filtradas.filter((r) => !grupoDaResposta(r, grupos));
    return filtradas.filter((r) => r.grupo_id === grupoAtivo);
  }, [templates, grupos, busca, grupoAtivo]);

  const selecionada = visiveis.find((r) => r.id === selecionadaId) ?? visiveis[0] ?? null;

  function contarDoGrupo(id: string): number {
    if (id === TODAS) return templates.length;
    if (id === SEM_GRUPO) return templates.filter((r) => !grupoDaResposta(r, grupos)).length;
    return templates.filter((r) => r.grupo_id === id).length;
  }

  function usar(r: MessageTemplate | null) {
    if (!r) return;
    onOpenChange(false);
    onUsar(r);
  }

  function moverSelecao(delta: number) {
    if (visiveis.length === 0) return;
    const atual = selecionada ? visiveis.findIndex((r) => r.id === selecionada.id) : -1;
    const proximo = Math.min(visiveis.length - 1, Math.max(0, atual + delta));
    const alvo = visiveis[proximo];
    if (!alvo) return;
    setSelecionadaId(alvo.id);
    document.getElementById(`resposta-${alvo.id}`)?.scrollIntoView({ block: "nearest" });
  }

  async function salvarEdicao() {
    if (!selecionada) return;
    const title = rascunho.title.trim();
    if (!title) {
      toast.error(t("Dê um título à resposta."));
      return;
    }
    setSalvando(true);
    try {
      await apiClient.patch(`/api/v1/message-templates/${selecionada.id}`, {
        title,
        body: rascunho.body,
      });
      await qc.invalidateQueries({ queryKey: CHAVE_DOS_TEMPLATES });
      toast.success(t("Resposta atualizada."));
      setEditando(false);
    } catch {
      toast.error(t("Não foi possível salvar. Você só pode editar respostas suas ou, se for gestor, as do escritório."));
    } finally {
      setSalvando(false);
    }
  }

  const textoDaPrevia = selecionada ? interpolateTemplate(selecionada.body, contato) : "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex h-[min(80vh,720px)] w-[min(96vw,1040px)] max-w-none flex-col gap-0 p-0 sm:max-w-none"
        data-testid="painel-de-respostas"
      >
        <div className="border-b border-border px-5 pt-4 pb-3">
          <DialogTitle className="text-base">{t("Respostas rápidas")}</DialogTitle>
          <DialogDescription className="text-xs">
            {t("Leia o texto completo antes de usar. Usar só coloca no campo, nada é enviado sem você.")}
          </DialogDescription>
          <Input
            ref={buscaRef}
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                moverSelecao(1);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                moverSelecao(-1);
              } else if (e.key === "Enter" && !editando) {
                e.preventDefault();
                usar(selecionada);
              }
            }}
            placeholder={t("Buscar por título, atalho ou grupo…")}
            className="mt-3 h-9"
            aria-label={t("Buscar resposta")}
          />
        </div>

        <div className="flex min-h-0 flex-1">
          {/* GRUPOS */}
          <nav className="w-44 shrink-0 overflow-y-auto border-r border-border p-2 max-md:hidden" aria-label={t("Grupos")}>
            {[
              { id: TODAS, name: t("Todas") },
              ...gruposOrdenados,
              ...(templates.some((r) => !grupoDaResposta(r, grupos)) && gruposOrdenados.length > 0
                ? [{ id: SEM_GRUPO, name: t("Sem grupo") }]
                : []),
            ].map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  setGrupoAtivo(g.id);
                  setBusca("");
                  setSelecionadaId(null);
                }}
                className={cn(
                  "flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs",
                  grupoAtivo === g.id && !busca.trim() ? "bg-accent/15 font-semibold text-text" : "hover:bg-muted",
                )}
              >
                <span className="truncate">{g.name}</span>
                <span className="ml-2 shrink-0 tabular-nums text-muted-foreground">{contarDoGrupo(g.id)}</span>
              </button>
            ))}
          </nav>

          {/* LISTA */}
          <ul className="w-72 shrink-0 overflow-y-auto border-r border-border p-2 max-sm:w-full" role="listbox" aria-label={t("Respostas")}>
            {visiveis.length === 0 && (
              <li className="px-2 py-6 text-center text-xs text-muted-foreground">{t("Nenhuma resposta encontrada.")}</li>
            )}
            {visiveis.map((r) => {
              const marcada = selecionada?.id === r.id;
              const grupo = grupoDaResposta(r, grupos);
              return (
                <li key={r.id} id={`resposta-${r.id}`}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={marcada}
                    onClick={() => {
                      setSelecionadaId(r.id);
                      setEditando(false);
                    }}
                    onDoubleClick={() => usar(r)}
                    className={cn(
                      "mb-1 w-full rounded-md border px-2.5 py-2 text-left",
                      marcada ? "border-accent bg-accent/10" : "border-transparent hover:bg-muted",
                    )}
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-sm font-medium">{r.title}</span>
                      {r.shortcut && <span className="shrink-0 text-[11px] text-muted-foreground">/{r.shortcut}</span>}
                    </span>
                    {grupo && grupoAtivo === TODAS && (
                      <span className="block text-[11px] text-muted-foreground">{grupo.name}</span>
                    )}
                    <span className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{r.body}</span>
                  </button>
                </li>
              );
            })}
          </ul>

          {/* PRÉVIA / EDIÇÃO */}
          <section className="flex min-w-0 flex-1 flex-col max-sm:hidden">
            {!selecionada ? (
              <p className="m-auto text-xs text-muted-foreground">{t("Escolha uma resposta para ler.")}</p>
            ) : editando ? (
              <div className="flex min-h-0 flex-1 flex-col gap-2 p-4">
                <Input
                  value={rascunho.title}
                  onChange={(e) => setRascunho((d) => ({ ...d, title: e.target.value }))}
                  aria-label={t("Título")}
                  maxLength={80}
                />
                <textarea
                  value={rascunho.body}
                  onChange={(e) => setRascunho((d) => ({ ...d, body: e.target.value }))}
                  spellCheck
                  lang="pt-BR"
                  aria-label={t("Texto da resposta")}
                  className="min-h-0 flex-1 resize-none rounded-md border border-input bg-background p-3 text-sm leading-relaxed focus:ring-1 focus:ring-ring focus:outline-hidden"
                />
                <p className="text-[11px] text-muted-foreground">
                  {t("Use {{primeiro_nome}} ou {{nome}} para o nome do cliente.")}
                </p>
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setEditando(false)} disabled={salvando}>
                    {t("Cancelar")}
                  </Button>
                  <Button size="sm" onClick={() => void salvarEdicao()} disabled={salvando}>
                    {salvando ? t("Salvando…") : t("Salvar")}
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2">
                  <h3 className="truncate text-sm font-semibold">{selecionada.title}</h3>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => {
                      setRascunho({ title: selecionada.title, body: selecionada.body });
                      setEditando(true);
                    }}
                  >
                    {t("Editar")}
                  </Button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto p-4">
                  <div className="max-w-prose rounded-lg rounded-tr-none bg-accent/10 p-3 text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere">
                    {textoDaPrevia || <span className="text-muted-foreground">{t("(sem texto)")}</span>}
                  </div>
                  {(selecionada.midias?.length ?? 0) > 0 && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      {t("Acompanha {n} arquivo(s).").replace("{n}", String(selecionada.midias?.length ?? 0))}
                    </p>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-3">
                  <Link href="/app/templates" className="text-xs text-muted-foreground underline">
                    {t("Organizar todas as respostas")}
                  </Link>
                  <Button size="sm" onClick={() => usar(selecionada)} data-testid="painel-de-respostas-usar">
                    {t("Usar esta resposta")}
                  </Button>
                </div>
              </>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
