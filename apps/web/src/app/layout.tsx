import type { Metadata } from "next";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { DM_Sans, Noto_Sans_Devanagari } from "next/font/google";
import { defaultLocale, isLocale } from "@hostel/i18n";
import { NotificationBell } from "@/components/notification-bell";
import { Providers } from "@/components/providers";
import { LOCALE_COOKIE } from "@/lib/locale-cookie";
import "./globals.css";

const dmSans = DM_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-dm-sans",
  display: "swap",
});

// Noto Sans Devanagari covers the Marathi and Hindi catalogs (NFR-9).
const notoSansDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-noto-devanagari",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Nivara",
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
      <body className={`${dmSans.variable} ${notoSansDevanagari.variable} min-h-screen bg-gray-100 pb-20 text-gray-900`}>
        <Providers>
          {children}
          <NotificationBell />
        </Providers>
      </body>
    </html>
  );
}
