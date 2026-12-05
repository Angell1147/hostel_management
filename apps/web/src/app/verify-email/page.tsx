"use client";

import { Suspense, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "@hostel/ui";
import { trpc } from "@/lib/trpc";
import { useLocale } from "@/lib/locale";

function VerifyEmailForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { t } = useLocale();
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    params.get("resent") ? t("verifyNeeded") : null,
  );
  const [busy, setBusy] = useState(false);
  const verifyCode = trpc.auth.verifyEmailCode.useMutation();
  const sendCode = trpc.auth.resendEmailCode.useMutation();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      await verifyCode.mutateAsync({
        email: email.trim().toLowerCase(),
        token: code.trim(),
      });
    } catch (caught) {
      setBusy(false);
      setError(caught instanceof Error ? caught.message : t("errorCode"));
      return;
    }

    setBusy(false);
    router.push("/login?verified=1");
    router.refresh();
  }

  async function resend() {
    setError(null);
    setNotice(null);
    let result: Awaited<ReturnType<typeof sendCode.mutateAsync>>;
    try {
      result = await sendCode.mutateAsync({ email: email.trim().toLowerCase() });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("errorSendCode"));
      return;
    }
    if (result.sent) {
      setNotice(t("codeSent"));
    } else if (result.reason === "already-verified") {
      setNotice(t("alreadyVerified"));
    } else {
      setError(t("noAccountToVerify"));
    }
  }

  return (
    <Card>
      <CardHeader className="space-y-1">
        <CardTitle className="text-2xl">{t("verifyTitle")}</CardTitle>
        <CardDescription>{t("verifySubtitle", { email: email || "…" })}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="verifyEmail">{t("email")}</Label>
            <Input
              id="verifyEmail"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="verifyCode">{t("code")}</Label>
            <Input
              id="verifyCode"
              inputMode="numeric"
              pattern="\d{6,10}"
              maxLength={10}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
              autoComplete="one-time-code"
              required
            />
          </div>

          {error ? (
            <p className="nb-alert" role="alert">
              {error}
            </p>
          ) : null}
          {notice ? (
            <p className="nb-alert nb-alert--success" role="status">
              {notice}
            </p>
          ) : null}

          <Button type="submit" className="w-full" disabled={busy || code.length < 6}>
            {busy ? t("loading") : t("verify")}
          </Button>
        </form>

        <div className="mt-6 flex items-center justify-between text-sm">
          <button type="button" className="nb-link" onClick={resend} disabled={!email}>
            {t("resendCode")}
          </button>
          <Link href="/login" className="nb-link">
            {t("backToSignIn")}
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

export default function VerifyEmailPage() {
  const { t } = useLocale();

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-16">
      <Suspense fallback={<p className="text-sm">{t("loading")}</p>}>
        <VerifyEmailForm />
      </Suspense>
    </main>
  );
}
