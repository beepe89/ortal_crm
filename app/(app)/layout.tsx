import { requireUser } from "@/lib/auth";
import { resolveTheme } from "@/lib/theme";
import { incentivesEnabled } from "@/lib/features";
import { formatMonth, monthOf } from "@/lib/calendar";
import { Sidebar, type NavItem } from "@/components/Sidebar";
import type { Role } from "@prisma/client";
import { openSignalCount } from "@/lib/market/view";

// Icônes de screens/_sidebar.dc.html (tracés 24×24, trait 1,8)
const ICON = {
  dashboard: "M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 9h8V3h-8z",
  accounts: "M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6",
  opportunities: "M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6",
  missions: "M3 7h18v13H3zM8 7V4h8v3",
  profiles: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  activity: "M3 5h18v16H3zM3 10h18M8 3v4M16 3v4",
  incentives: "M3 3v18h18M7 15l4-4 3 3 6-7",
  finance: "M3 17l6-6 4 4 8-8M14 7h7v7",
  leads: "M6 3h9l5 5v13H6zM14 3v6h6M9 13h8M9 17h6",
  radar: "M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M12 12m-5 0a5 5 0 1 0 10 0a5 5 0 1 0 -10 0M12 12l6-6",
  signals: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 17l.8 2.2L22 20l-2.2.8L19 23l-.8-2.2L16 20l2.2-.8z",
  admin:
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.8 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3.2 14H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
};

const ROLE_LABELS: Record<Role, string> = {
  ADMIN: "Administrateur",
  MANAGER: "Manager",
  COMMERCIAL: "Commercial",
  CONSULTANT: "Consultant",
};

/** Liens visibles selon le rôle : un lien n'apparaît que si le rôle peut ouvrir la page. */
function navFor(role: Role, openSignals: number): NavItem[] {
  const month = formatMonth(monthOf(new Date()));
  const dashboard: NavItem = { href: "/dashboard", match: "/dashboard", label: "Tableau de bord", icon: ICON.dashboard };
  if (role === "CONSULTANT") {
    return [dashboard, { href: `/activity/${month}`, match: "/activity", label: "Mon activité", icon: ICON.activity }];
  }
  const items: NavItem[] = [
    dashboard,
    { href: "/accounts", match: "/accounts", label: "Comptes", icon: ICON.accounts, section: "Commercial" },
    { href: "/opportunities", match: "/opportunities", label: "Opportunités", icon: ICON.opportunities },
    ...(role === "ADMIN" || role === "COMMERCIAL"
      ? [
          // the radar replaces the job-offer signals in the sidebar; /signals stays reachable from /radar (WO-009)
          { href: "/radar", match: "/radar", label: "Radar", icon: ICON.radar, badge: openSignals },
          { href: "/leads", match: "/leads", label: "Dossiers", icon: ICON.leads },
        ]
      : []),
    { href: "/missions", match: "/missions", label: "Missions", icon: ICON.missions, section: "Delivery" },
    { href: "/profiles", match: "/profiles", label: "Profils", icon: ICON.profiles },
  ];
  // Activité : vue mensuelle pour ADMIN et MANAGER ; un commercial n'a pas de compte rendu
  if (role === "ADMIN" || role === "MANAGER") {
    items.push({ href: `/activity?month=${month}`, match: "/activity", label: "Activité", icon: ICON.activity });
  }
  const pilotage: NavItem[] = [];
  if (role === "ADMIN") pilotage.push({ href: "/finance", match: "/finance", label: "Marge", icon: ICON.finance });
  if (incentivesEnabled() && (role === "ADMIN" || role === "MANAGER")) {
    pilotage.push({ href: "/incentives", match: "/incentives", label: "Incentives", icon: ICON.incentives });
  }
  if (role === "ADMIN") pilotage.push({ href: "/admin/users", match: "/admin", label: "Administration", icon: ICON.admin });
  if (pilotage.length) pilotage[0].section = "Pilotage";
  return [...items, ...pilotage];
}

const initialsOf = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <div className="shell">
      <Sidebar items={navFor(user.role, user.role === "ADMIN" || user.role === "COMMERCIAL" ? await openSignalCount() : 0)} user={{ name: user.name, initials: initialsOf(user.name), roleLabel: ROLE_LABELS[user.role] }} theme={await resolveTheme()} />
      <main className="shell-main">{children}</main>
    </div>
  );
}
