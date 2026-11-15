"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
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

export default function ForgotPasswordPage() {
  const { t } = useLocale();
  const [email, setEmail] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const requestCode = trpc.auth.requestPasswordResetCode.useMutation();
  const resetWithCode = trpc.auth.resetPasswordWithCode.useMutation();

  const cleanEmail = email.trim().toLowerCase();

  async function sendCode(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await requestCode.mutateAsync({ email: cleanEmail });
    } catch (caught) {
      setBusy(false);
      setError(caught instanceof Error ? caught.message : t("errorRequestCode"));
      return;
    }
    setBusy(false);
    setCodeSent(true);
    setNotice(t("codeSent"));
  }

  async function reset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await resetWithCode.mutateAsync({
        email: cleanEmail,
        token: code.trim(),
        password,
      });
    } catch (caught) {
      setBusy(false);
      setError(caught instanceof Error ? caught.message : t("errorResetPassword"));
      return;
    }
    setBusy(false);
    setDone(true);
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-16">
      <Card>
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl">{t("resetTitle")}</CardTitle>
          <CardDescription>{t("resetSubtitle")}</CardDescription>
        </CardHeader>
        <CardContent>
          {done ? (
            <div className="space-y-4">
              <p className="nb-alert nb-alert--success" role="status">
                {t("passwordReset")}
              </p>
              <Link href="/login" className="nb-btn nb-btn--primary w-full">
                {t("signIn")}
              </Link>
            </div>
          ) : !codeSent ? (
            <form onSubmit={sendCode} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="resetEmail">{t("email")}</Label>
                <Input
                  id="resetEmail"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="email"
                  required
                />
              </div>
              {error ? (
                <p className="nb-alert" role="alert">
                  {error}
                </p>
              ) : null}
              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? t("loading") : t("sendCode")}
              </Button>
            </form>
          ) : (
            <form onSubmit={reset} className="space-y-4">
              <p className="text-sm font-medium">{cleanEmail}</p>
              <div className="space-y-2">
                <Label htmlFor="resetCode">{t("code")}</Label>
                <Input
                  id="resetCode"
                  inputMode="numeric"
                  pattern="\d{6,10}"
                  maxLength={10}
                  value={code}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                  autoComplete="one-time-code"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="resetPassword">{t("newPassword")}</Label>
                <Input
                  id="resetPassword"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                  minLength={8}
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
                {busy ? t("loading") : t("resetPassword")}
              </Button>
              <button type="button" className="nb-link text-sm" onClick={() => sendCode()}>
                {t("resendCode")}
              </button>
            </form>
          )}

          <p className="mt-6 text-center text-sm">
            <Link href="/login" className="nb-link">
              {t("backToSignIn")}
            </Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
