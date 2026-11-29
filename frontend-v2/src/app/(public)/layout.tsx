'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Home,
  Info,
  ShieldCheck,
  Shield,
  HelpCircle,
  Mail,
  Bell,
  ChevronDown,
  CheckCircle2
} from 'lucide-react';
import { CasahostLogo } from '@/components/ui/CasahostLogo';
import { cn } from '@/lib/utils';

interface NavItem {
  label: string;
  subtitle?: string;
  href: string;
  icon: React.ElementType;
}

const navItems: NavItem[] = [
  {
    label: 'Login',
    subtitle: 'Owner Access',
    href: '/login',
    icon: Home,
  },
  {
    label: 'About Casahost',
    href: '#about',
    icon: Info,
  },
  {
    label: 'Security',
    href: '#security',
    icon: ShieldCheck,
  },
  {
    label: 'Privacy',
    href: '#privacy',
    icon: CheckCircle2,
  },
  {
    label: 'Help Center',
    href: '#help',
    icon: HelpCircle,
  },
  {
    label: 'Contact Us',
    href: '#contact',
    icon: Mail,
  },
];

export default function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#F3F4F6]">
      {/* Left Sidebar */}
      <aside className="flex w-64 flex-col justify-between border-r border-[#E5E7EB] bg-white p-6 shadow-sm shrink-0">
        <div>
          {/* Brand Logo */}
          <div className="mb-8 px-2">
            <CasahostLogo size={34} />
          </div>

          {/* Navigation Links */}
          <nav className="space-y-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href || (item.href === '/login' && pathname === '/');

              if (isActive && item.subtitle) {
                return (
                  <Link
                    key={item.label}
                    href={item.href}
                    className="flex items-center gap-3.5 rounded-2xl bg-[#EEF2FF] p-3 text-[#4F46E5] shadow-xs transition-all"
                  >
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#4F46E5] text-white shadow-xs">
                      <Icon className="h-4.5 w-4.5" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold leading-tight text-[#4F46E5]">
                        {item.label}
                      </div>
                      <div className="text-xs font-normal text-[#818CF8]">
                        {item.subtitle}
                      </div>
                    </div>
                  </Link>
                );
              }

              return (
                <Link
                  key={item.label}
                  href={item.href}
                  className="flex items-center gap-3.5 rounded-xl px-3.5 py-2.5 text-sm font-medium text-[#4B5563] transition-colors hover:bg-gray-100 hover:text-[#111827]"
                >
                  <Icon className="h-4.5 w-4.5 text-[#9CA3AF]" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Footer */}
        <div className="space-y-4">
          {/* Security Guarantee Box */}
          <div className="rounded-2xl border border-[#EEF2F6] bg-[#F8FAFC] p-4 text-center">
            <div className="mx-auto mb-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-[#EEF2FF] text-[#4F46E5]">
              <Shield className="h-4.5 w-4.5" />
            </div>
            <div className="text-xs font-semibold text-[#1F2937]">
              Enterprise Grade Security
            </div>
            <div className="mt-1 text-[11px] leading-relaxed text-[#6B7280]">
              End-to-end encryption<br />Bank-level protection
            </div>
          </div>

          {/* Copyright */}
          <div className="text-[11px] text-[#9CA3AF] px-1">
            © 2024 Casahost<br />
            All rights reserved
          </div>
        </div>
      </aside>

      {/* Right Main Content Area */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Top Header */}
        <header className="flex h-16 items-center justify-end gap-5 border-b border-[#E5E7EB] bg-white px-8 shrink-0">
          {/* Notifications */}
          <button
            type="button"
            className="relative flex h-10 w-10 items-center justify-center rounded-full border border-gray-200 text-gray-600 transition-colors hover:bg-gray-50"
            aria-label="Notifications"
          >
            <Bell className="h-4.5 w-4.5" />
            <span className="absolute -top-0.5 -right-0.5 flex h-4.5 w-4.5 items-center justify-center rounded-full bg-[#4F46E5] text-[10px] font-bold text-white">
              2
            </span>
          </button>

          {/* User Profile */}
          <div className="flex items-center gap-3 border-l border-gray-200 pl-5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <div aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700 ring-1 ring-gray-200">OW</div>
            <div className="flex flex-col text-left">
              <span className="text-xs font-semibold text-[#111827]">
                Owner Portal
              </span>
              <span className="text-[11px] text-[#6B7280]">Secure sign-in</span>
            </div>
            <ChevronDown className="h-3.5 w-3.5 text-gray-400" />
          </div>
        </header>

        {/* Dynamic Page View */}
        <main className="flex-1 overflow-y-auto p-6 md:p-8 bg-[#F3F4F6]">
          {children}
        </main>
      </div>
    </div>
  );
}
