"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { locales, translate, type Locale } from "@hostel/i18n";
import { Button, Card, CardContent, CardHeader, CardTitle, Label } from "@hostel/ui";
import { LOCALE_LABELS, readLocaleCookie, writeLocaleCookie } from "@/lib/locale";
import { trpc } from "@/lib/trpc";

// firstTime: the one-off card shown until a student picks a language (D-02).
// Otherwise a compact switcher that saves immediately.
export function LanguagePicker({ current, firstTime }: { current: Locale; firstTime: boolean }) {
  const router = useRouter();
  const [choice, setChoice] = useState<Locale>(current);
  const save = trpc.auth.setLocale.useMutation({
    onSuccess: ({ locale }) => {
      writeLocaleCookie(locale);
      router.refresh();
    },
  });

  // Keep the cookie mirror in sync with the saved account value.
  useEffect(() => {
    if (!firstTime && readLocaleCookie() !== current) writeLocaleCookie(current);
  }, [current, firstTime]);

  if (!firstTime) {
    return (
      <label className="flex items-center gap-2 text-sm font-medium">
        <span className="sr-only">{translate(current, "language")}</span>
        <select
          className="nb-input py-1"
          value={current}
          disabled={save.isPending}
          onChange={(event) => save.mutate({ locale: event.target.value as Locale })}
        >
          {locales.map((locale) => (
            <option key={locale} value={locale}>
              {LOCALE_LABELS[locale]}
            </option>
          ))}
        </select>
      </label>
    );
  }

  return (
    <Card className="nb-card--paper">
      <CardHeader>
        <CardTitle>{translate(choice, "chooseLanguage")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-muted-foreground">{translate(choice, "chooseLanguageSubtitle")}</p>
        <fieldset className="flex flex-wrap gap-3">
          <legend className="sr-only">{translate(choice, "language")}</legend>
          {locales.map((locale) => (
            <Label
              key={locale}
              className={`nb-btn ${choice === locale ? "nb-btn--yellow" : "nb-btn--secondary"} cursor-pointer`}
            >
              <input
                type="radio"
                name="firstLanguage"
                className="sr-only"
                value={locale}
                checked={choice === locale}
                onChange={() => setChoice(locale)}
              />
              {LOCALE_LABELS[locale]}
            </Label>
          ))}
        </fieldset>
        {save.error ? <p className="nb-alert">{save.error.message}</p> : null}
        <Button type="button" disabled={save.isPending} onClick={() => save.mutate({ locale: choice })}>
          {translate(choice, "saveLanguage")}
        </Button>
      </CardContent>
    </Card>
  );
}
