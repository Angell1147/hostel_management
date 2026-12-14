"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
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
import { authClient } from "@/lib/auth-client";
import { useLocale } from "@/lib/locale";

type Mode = "signin" | "signup";

export default function LoginPage() {
  const router = useRouter();
  const { t } = useLocale();
  const [mode, setMode] = useState<Mode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("verified") === "1") {
      setNotice(t("emailVerifiedSignIn"));
    }
  }, [t]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);

    const cleanEmail = email.trim().toLowerCase();

    try {
      if (mode === "signup") {
        const { error: signUpError } = await authClient.signUp.email({
          name,
          email: cleanEmail,
          password,
        });
        if (signUpError) {
          throw new Error(signUpError.message ?? t("errorSignUp"));
        }
        // New accounts verify their email with a 6-digit code first (D-123).
        router.push(`/verify-email?email=${encodeURIComponent(cleanEmail)}`);
      } else {
        const { error: signInError } = await authClient.signIn.email({
          email: cleanEmail,
          password,
        });
        if (signInError) {
          if (signInError.code === "EMAIL_NOT_VERIFIED") {
            router.push(
              `/verify-email?email=${encodeURIComponent(cleanEmail)}&resent=1`,
            );
            return;
          }
          throw new Error(signInError.message ?? t("errorSignIn"));
        }
        window.location.assign("/dashboard");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("errorGeneric"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-gray-100 px-6 py-10">
      <div className="mx-auto flex min-h-[calc(100vh-5rem)] max-w-md flex-col justify-center">
        <div className="mb-8 text-center">
          <img src="/logo.jpg" alt="Nivara logo" className="mx-auto mb-4 h-16 w-16 rounded-full object-cover ring-1 ring-gray-200 shadow-sm" />
          <p className="text-sm font-semibold text-gray-900">Nivara</p>
          <p className="text-sm text-gray-500">VJTI Hostel</p>
        </div>
        <Card className="shadow-sm">
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl">
            {mode === "signin" ? t("signIn") : t("signUp")}
          </CardTitle>
          <CardDescription>
            {mode === "signin" ? t("signInSubtitle") : t("signUpSubtitle")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4">
            {mode === "signup" && (
              <div className="space-y-2">
                <Label htmlFor="name">{t("name")}</Label>
                <Input
                  id="name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  autoComplete="name"
                  required
                />
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="email">{t("email")}</Label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="password">{t("password")}</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={
                  mode === "signin" ? "current-password" : "new-password"
                }
                minLength={8}
                required
              />
            </div>

            {error && (
              <p className="nb-alert" role="alert">
                {error}
              </p>
            )}
            {notice && (
              <p className="nb-alert nb-alert--success" role="status">
                {notice}
              </p>
            )}

            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? t("loading") : t("submit")}
            </Button>
          </form>

          <div className="mt-6 flex items-center justify-between text-sm text-muted-foreground">
            <span>{mode === "signin" ? t("noAccount") : t("haveAccount")}</span>
            <button
              type="button"
              className="nb-link"
              onClick={() => {
                setMode(mode === "signin" ? "signup" : "signin");
                setError(null);
                setNotice(null);
              }}
            >
              {mode === "signin" ? t("signUp") : t("signIn")}
            </button>
          </div>

          {mode === "signin" ? (
            <p className="mt-4 text-sm">
              <Link href="/forgot-password" className="nb-link">
                {t("forgotPassword")}
              </Link>
            </p>
          ) : null}

          <p className="mt-6 text-center text-sm">
            <Link href="/" className="nb-link">
              {t("appName")}
            </Link>
          </p>
        </CardContent>
      </Card>
      </div>
    </main>
  );
}
