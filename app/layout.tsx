import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ortal CRM",
  description: "Gestion interne du cabinet de conseil SAP Ortal",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
