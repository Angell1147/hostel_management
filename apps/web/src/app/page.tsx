import Link from "next/link";
import { headers } from "next/headers";
import { getSessionCookie } from "better-auth/cookies";
import { buttonVariants, Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { getTranslator } from "@/lib/locale-server";

export default async function HomePage() {
  const { t } = await getTranslator();
  // Cookie presence only (no database call). A stale cookie is harmless:
  // /dashboard sends anyone without a live session back to /login.
  const signedIn = Boolean(getSessionCookie(await headers()));

  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center gap-10 px-6 py-16">
      <header className="space-y-4">
        <p className="nb-tag">{t("vjtiHostel")}</p>
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">{t("appName")}</h1>
        <p className="max-w-2xl text-lg text-muted-foreground">{t("tagline")}</p>
        <div className="flex flex-wrap gap-3">
          {signedIn ? (
            <Link href="/dashboard" className={buttonVariants()}>
              {t("dashboard")}
            </Link>
          ) : (
            <Link href="/login" className={buttonVariants()}>
              {t("signIn")}
            </Link>
          )}
        </div>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>{t("welcome")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p>{t("landingIntro")}</p>
        </CardContent>
      </Card>
    </main>
  );
}
