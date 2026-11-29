import type { ReactNode } from "react";
import { Footer } from "./footer";
import { TopBar } from "./top-bar";

export interface AdminShellProps {
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly searchPlaceholder?: string | undefined;
  readonly activeItem: string;
  readonly children: ReactNode;
  readonly contextRail?: ReactNode;
  readonly header?: ReactNode;
  readonly footer?: ReactNode;
  readonly shellClassName?: string | undefined;
  readonly mainClassName?: string | undefined;
}

export function AdminShell({
  title,
  subtitle,
  searchPlaceholder,
  children,
  contextRail,
  header,
  footer,
  shellClassName = "",
  mainClassName = "",
}: AdminShellProps) {
  return (
    <div
      className={`casahost-admin-shell min-h-screen bg-[var(--ch-canvas)] text-[var(--ch-text)] ${title === "Devices · Inventory" ? "hardware-shell" : ""} ${shellClassName}`}
    >
      <div
        className="casahost-admin-shell__workspace grid min-h-screen"
        style={{ gridTemplateRows: "var(--ch-topbar) 1fr 38px" }}
      >
        {header ?? (
          <TopBar
            title={title}
            subtitle={subtitle}
            searchPlaceholder={searchPlaceholder}
          />
        )}
        <div
          className={`grid min-h-0 ${contextRail ? "grid-cols-[minmax(0,1fr)_var(--ch-context-rail)] max-[1080px]:grid-cols-[minmax(0,1fr)_210px] max-[900px]:grid-cols-1" : ""}`}
        >
          <main className={`min-w-0 ${mainClassName ? mainClassName : 'p-5 max-[720px]:p-3'}`}>
            {children}
          </main>
          {contextRail}
        </div>
        {footer ?? <Footer />}
      </div>
    </div>
  );
}
