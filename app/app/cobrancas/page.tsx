import type { Metadata } from "next";
import { requireAuth } from "@/lib/auth/server";
import { traduzir } from "@/lib/i18n/dicionario";

import { CobrancasClient } from "./_components/CobrancasClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Cobranças" };

/** Fork Cavalcante & Guedes: a fila de cobrança que vem do Controle financeiro. */
export default async function CobrancasPage() {
  const user = await requireAuth();
  const t = (texto: string) => traduzir(texto, user.idioma);
  return (
    <div className="flex h-full flex-col gap-6 md:p-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{t("Cobranças")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("Lembretes de pagamento do Controle financeiro. Confira e envie pelo WhatsApp do escritório.")}
        </p>
      </header>
      <CobrancasClient />
    </div>
  );
}
