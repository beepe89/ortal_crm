"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Refreshes the server component every `ms` while `active` (progress of a running agent). */
export function AutoRefresh({ active, ms = 2000 }: { active: boolean; ms?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), ms);
    return () => clearInterval(t);
  }, [active, ms, router]);
  return null;
}
