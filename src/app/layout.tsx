import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Noto_Sans_TC, Space_Grotesk } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-space-grotesk",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["500", "700", "800"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

const notoSansTc = Noto_Sans_TC({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-noto-sans-tc",
  display: "swap",
});

export const metadata: Metadata = {
  title: "GLACIER Air Hockey · 冰嵐氣墊球｜即時連線對戰",
  description:
    "60fps 精緻瀏覽器氣墊球遊戲 — 支援單人 AI、雙人同機與即時線上連線對戰，鍵盤、滑鼠與手機觸控流暢操控。",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#090F1C",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="zh-Hant"
      className={`${spaceGrotesk.variable} ${jetbrainsMono.variable} ${notoSansTc.variable}`}
    >
      <body className="bg-[#090F1C] font-sans text-slate-50 antialiased overflow-hidden">
        {children}
      </body>
    </html>
  );
}
