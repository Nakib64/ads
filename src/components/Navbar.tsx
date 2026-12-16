"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function Navbar() {
  const pathname = usePathname();

  const navItems = [
    { href: "/", label: "Game" },
    { href: "/analytics", label: "Telemetry" },
    { href: "/setup", label: "Setup" },
  ];

  return (
    <header className="sticky top-0 z-30 bg-[#e8eef5]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <Link href="/" className="flex items-center gap-3">
          <span className="neu-card flex h-10 w-10 items-center justify-center rounded-2xl font-mono text-lg font-black text-emerald-600">
            ∑
          </span>
          <span className="text-lg font-extrabold tracking-tight text-slate-800">
            CalcPulse
          </span>
        </Link>

        <nav className="flex items-center gap-2.5" aria-label="Primary navigation">
          {navItems.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                  active
                    ? "neu-btn-pressed text-emerald-700"
                    : "neu-btn text-slate-600 hover:text-slate-900"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
