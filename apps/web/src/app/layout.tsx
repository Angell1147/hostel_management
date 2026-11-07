import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Space_Grotesk } from "next/font/google";
import { NotificationBell } from "@/components/notification-bell";
import { Providers } from "@/components/providers";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-space-grotesk",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Hostel Management",
  description:
    "Allotment, mess, fees, security registers, notices and marketplace for the college hostel.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className={`${spaceGrotesk.variable} min-h-screen`}>
        <Providers>
          {children}
          <NotificationBell />
        </Providers>
      </body>
    </html>
  );
}
