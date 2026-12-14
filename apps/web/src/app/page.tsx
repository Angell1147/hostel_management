import Link from "next/link";
import { headers } from "next/headers";
import { getSessionCookie } from "better-auth/cookies";
import { buttonVariants } from "@hostel/ui";
import { getTranslator } from "@/lib/locale-server";

export default async function HomePage() {
  const { t } = await getTranslator();
  const signedIn = Boolean(getSessionCookie(await headers()));

  return (
    <main className="min-h-screen bg-gray-100">
      <div className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <img src="/logo.jpg" alt="Nivara logo" className="h-10 w-10 rounded-full object-cover ring-1 ring-gray-200" />
            <div>
              <div className="text-sm font-bold text-gray-900">Nivara</div>
              <div className="text-xs text-gray-500">VJTI Hostel</div>
            </div>
          </div>
          <Link href={signedIn ? "/dashboard" : "/login"} className={buttonVariants()}>
            {signedIn ? t("dashboard") : t("signIn")}
          </Link>
        </div>
      </div>

      <div className="mx-auto max-w-4xl px-6 py-20 lg:py-28">
        <div className="max-w-2xl space-y-6">
          <p className="inline-flex rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-blue-700">
            {t("vjtiHostel")}
          </p>
          <h1 className="text-4xl font-bold tracking-tight text-gray-900 sm:text-5xl">
            {t("appName")}
          </h1>
          <p className="max-w-xl text-lg leading-8 text-gray-600">{t("tagline")}</p>
          <div className="flex flex-wrap gap-3">
            <Link href={signedIn ? "/dashboard" : "/login"} className={buttonVariants({ size: "lg" })}>
              {signedIn ? t("dashboard") : t("signIn")}
            </Link>
            {!signedIn ? (
              <Link href="/login" className={buttonVariants({ variant: "secondary", size: "lg" })}>
                {t("signUp")}
              </Link>
            ) : null}
          </div>
          <p className="text-sm text-gray-500">{t("landingIntro")}</p>
        </div>
      </div>
    </main>
  );
}
