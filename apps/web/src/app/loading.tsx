import { getTranslator } from "@/lib/locale-server";

export default async function Loading() {
  const { t } = await getTranslator();
  return <main className="mx-auto max-w-5xl px-6 py-12">{t("shared.loadingPage")}</main>;
}
