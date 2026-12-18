import type { Metadata } from "next";
import { Archivo, Geist, Geist_Mono, JetBrains_Mono } from "next/font/google";
import { resolveTheme } from "@/lib/theme";
import "./globals.css";

// Polices des deux thèmes (docs/design/themes.md) : Geist et Geist Mono pour « claude », Archivo (axe wdth) et
// JetBrains Mono pour « not_claude ». Le thème choisit via --font-ui, --font-num et --font-mono.
const geist = Geist({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-geist", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-geist-mono", display: "swap" });
const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo", display: "swap" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "600", "800"], variable: "--font-jetbrains", display: "swap" });

export const metadata: Metadata = {
  title: "Ortal CRM",
  description: "Gestion interne du cabinet de conseil SAP Ortal",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = await resolveTheme();
  return (
    <html lang="fr" data-theme={theme} className={`${geist.variable} ${geistMono.variable} ${archivo.variable} ${jetbrains.variable}`}>
      <body>{children}</body>
    </html>
  );
}
