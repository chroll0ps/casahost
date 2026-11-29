export function Footer({ className = "" }: { readonly className?: string }) {
  return (
    <footer className={`flex h-[38px] items-center justify-between border-t border-[var(--ch-border)] bg-white px-5 text-[9px] font-medium text-[var(--ch-text-secondary)] max-[720px]:px-3 ${className}`.trim()}>
      <span>© 2026 Casahost. All rights reserved.</span>
      <div className="flex items-center gap-6 max-[720px]:gap-2">
        <span className="font-semibold text-[var(--ch-text)]">Casahost Admin v2.4.0</span>
        <span className="max-[520px]:hidden text-[8.5px] text-[#20b15a] bg-[#eaf8f0] px-2 py-0.5 rounded-md font-bold">● System Online</span>
      </div>
    </footer>
  );
}
