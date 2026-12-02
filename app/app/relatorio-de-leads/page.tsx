import type { Metadata } from "next";
import { requireAuth } from "@/lib/auth/server";
import { traduzir } from "@/lib/i18n/dicionario";

import { RelatorioDeLeadsClient } from "./_components/RelatorioDeLeadsClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Relatório de leads" };

export default async function RelatorioDeLeadsPage() {
  const user = await requireAuth();
  const t = (texto: string) => traduzir(texto, user.idioma);
  return (
    <div className="flex h-full flex-col gap-6 md:p-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{t("Relatório de leads")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("Quinzenal ou mensal: quantos entraram, de onde vieram, de que estado e quantos fecharam.")}
        </p>
      </header>
      <RelatorioDeLeadsClient />
    </div>
  );
}
