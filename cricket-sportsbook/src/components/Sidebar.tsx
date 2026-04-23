"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { clsx } from "clsx";
import {
  Home,
  Radio,
  CalendarDays,
  TrendingUp,
  FileText,
  Inbox,
  ShieldCheck,
  BookOpen,
  Sliders,
  User,
  Lock,
  LogOut
} from "lucide-react";

type MeUser = {
  user: { id: number; email: string; firstName: string; role: string } | null;
};

const NAV = [
  { href: "/", label: "Home", icon: Home },
  { href: "/?live=1", label: "In-Play Cricket", icon: Radio },
  { href: "/?upcoming=1", label: "Upcoming", icon: CalendarDays },
  { href: "/my-bets", label: "Open Bets", icon: Inbox },
  { href: "/my-bets?status=settled", label: "Settled Bets", icon: BookOpen },
  { href: "/wallet", label: "Profit / Loss", icon: TrendingUp },
  { href: "/wallet#statements", label: "A/C Statement", icon: FileText },
  { href: "/rules", label: "Rules & T&C", icon: ShieldCheck },
  { href: "/account#stakes", label: "Edit Stakes", icon: Sliders },
  { href: "/account", label: "Profile", icon: User },
  { href: "/account#security", label: "Secure Auth", icon: Lock }
];

export default function Sidebar({ me }: { me: MeUser }) {
  const pathname = usePathname();
  const router = useRouter();

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-logo">
        <div className="sidebar-logo-mark">🐯</div>
        <div className="sidebar-logo-text">CRICKET <span>EXCH</span></div>
      </div>
      <nav className="sidebar-nav">
        {NAV.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href.split("#")[0].split("?")[0];
          return (
            <Link
              key={item.label}
              href={item.href}
              className={clsx("sidebar-link", active && "active")}
            >
              <Icon size={14} className="sidebar-link-icon" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="sidebar-footer">
        {me?.user ? (
          <button onClick={logout} className="sidebar-logout">
            <LogOut size={14} /> Logout
          </button>
        ) : (
          <Link href="/login" className="sidebar-logout" style={{ textDecoration: "none" }}>
            Log in
          </Link>
        )}
      </div>
    </aside>
  );
}
