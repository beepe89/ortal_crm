"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { logoutAction } from "@/app/(app)/actions";
import { setThemeAction } from "@/app/theme-actions";
import type { ThemeId } from "@/lib/theme";

export type NavItem = {
  href: string;
  /** Préfixe d'URL qui rend le lien courant (ex. "/activity" pour /activity/2026-12). */
  match: string;
  label: string;
  icon: string; // tracé SVG (icônes de screens/_sidebar.dc.html)
  section?: string;
  /** Counter shown on the right (e.g. open AI signals). */
  badge?: number;
};

/** Barre latérale sombre de screens/_sidebar.dc.html. Les liens arrivent déjà filtrés par rôle. */
export function Sidebar({
  items,
  user,
  theme,
}: {
  items: NavItem[];
  user: { name: string; initials: string; roleLabel: string };
  theme: ThemeId;
}) {
  const pathname = usePathname();
  const current = items
    .filter((i) => pathname === i.match || pathname.startsWith(`${i.match}/`))
    .sort((a, b) => b.match.length - a.match.length)[0];

  return (
    <nav className="shell-nav" aria-label="Navigation principale">
      <div className="nav-brand">
        <div className="nav-logo" aria-hidden="true">O</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <span className="nav-brand-name">Ortal CRM</span>
          <span className="nav-brand-sub">Ortal Consulting</span>
        </div>
      </div>

      <div className="nav-links">
        {items.map((i) => (
          <div key={i.href}>
            {i.section && <div className="nav-section">{i.section}</div>}
            <Link className="nav-link" href={i.href} aria-current={current === i ? "page" : undefined}>
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d={i.icon} />
              </svg>
              <span style={{ flex: 1 }}>{i.label}</span>
              {!!i.badge && <span className="nav-badge" aria-label={`${i.badge} à traiter`}>{i.badge}</span>}
            </Link>
          </div>
        ))}
      </div>

      <div style={{ flex: 1 }} />

      <div className="nav-user">
        <div className="nav-avatar" aria-hidden="true">{user.initials}</div>
        <div style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}>
          <Link className="nav-user-name" href="/account/password" title="Changer mon mot de passe">{user.name}</Link>
          <span className="nav-user-role">{user.roleLabel}</span>
          <form action={setThemeAction}>
            <input type="hidden" name="back" value={pathname} />
            <input type="hidden" name="theme" value={theme === "claude" ? "not_claude" : "claude"} />
            <button type="submit" className="nav-theme-btn" title={`Passer au thème ${theme === "claude" ? "not_claude" : "Claude"}`}>
              Thème : {theme === "claude" ? "Claude" : "not_claude"} <span aria-hidden="true">⇄</span>
            </button>
          </form>
        </div>
        <form action={logoutAction}>
          <button type="submit" className="nav-icon-btn" aria-label="Se déconnecter" title="Se déconnecter">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
            </svg>
          </button>
        </form>
      </div>
    </nav>
  );
}
