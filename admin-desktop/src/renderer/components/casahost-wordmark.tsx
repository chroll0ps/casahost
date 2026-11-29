export function CasahostMark({ className = '' }: { readonly className?: string }) {
  return (
    <span className={`relative grid size-6 place-items-center ${className}`} aria-hidden="true">
      <span className="absolute left-1 top-1 size-3 rotate-45 rounded-[3px] border-[3px] border-[var(--ch-brand)]" />
      <span className="absolute bottom-1 right-0.5 size-2 rounded-[2px] bg-[var(--ch-brand)]" />
    </span>
  );
}

export function CasahostWordmark({
  size = 'sm',
  className = '',
}: {
  readonly size?: 'sm' | 'md';
  readonly className?: string;
}) {
  return (
    <div className={`inline-flex items-center gap-2 ${className}`} aria-label="Casahost Admin Desktop">
      <CasahostMark className={size === 'md' ? 'scale-125' : ''} />
      <span className={`${size === 'md' ? 'text-[21px]' : 'text-[15px]'} font-bold tracking-[-0.04em] text-[var(--ch-text)]`}>casahost</span>
    </div>
  );
}
