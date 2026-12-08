import type { Metadata } from "next";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { Noto_Sans_Devanagari, Space_Grotesk } from "next/font/google";
import { defaultLocale, isLocale } from "@hostel/i18n";
import { NotificationBell } from "@/components/notification-bell";
import { Providers } from "@/components/providers";
import { LOCALE_COOKIE } from "@/lib/locale-cookie";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-space-grotesk",
  display: "swap",
});

// Noto Sans Devanagari covers the Marathi and Hindi catalogs (NFR-9).
const notoSansDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari", "latin"],
  weight: ["400", "700"],
  variable: "--font-noto-devanagari",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Hostel Management",
  description:
    "Allotment, mess, fees, security registers, notices and marketplace for the college hostel.",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const cookieLocale = cookieStore.get(LOCALE_COOKIE)?.value ?? "";
  const locale = isLocale(cookieLocale) ? cookieLocale : defaultLocale;

  return (
    <html lang={locale}>
      {/* pb-20 keeps the last row of every page clear of the floating notification bell. */}
      <body className={`${spaceGrotesk.variable} ${notoSansDevanagari.variable} min-h-screen pb-20`}>
        <Providers>
          {children}
          <NotificationBell />
        </Providers>
      </body>
    </html>
  );
}
