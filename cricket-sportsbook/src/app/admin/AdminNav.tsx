"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { clsx } from "clsx";

const LINKS = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/matches", label: "Matches" },
  { href: "/admin/bets", label: "Bets" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/audit", label: "Audit" }
];

export default function AdminNav() {
  const pathname = usePathname();
  return (
    <nav className="flex items-center gap-1">
      {LINKS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          className={clsx("nav-link", pathname === l.href && "active")}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
