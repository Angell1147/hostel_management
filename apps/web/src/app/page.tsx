import Link from "next/link";
import { buttonVariants, Card, CardContent, CardHeader, CardTitle } from "@hostel/ui";
import { defaultLocale, translate } from "@hostel/i18n";

const t = (key: Parameters<typeof translate>[1]) => translate(defaultLocale, key);

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center gap-10 px-6 py-16">
      <header className="space-y-4">
        <p className="nb-tag">VJTI Hostel</p>
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">{t("appName")}</h1>
        <p className="max-w-2xl text-lg text-muted-foreground">{t("tagline")}</p>
        <div className="flex flex-wrap gap-3">
          <Link href="/login" className={buttonVariants()}>
            {t("signIn")}
          </Link>
          <Link href="/dashboard" className={buttonVariants({ variant: "outline" })}>
            {t("dashboard")}
          </Link>
        </div>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>{t("welcome")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p>{t("m0Notice")}</p>
          <p>
            M1 will add registration, allotment groups, ranked preferences, offers with a 3-day
            expiry, and the published ranklist.
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
