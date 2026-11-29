export interface AvatarProps { readonly name: string; readonly src?: string; readonly size?: 'sm' | 'md' | 'lg'; readonly status?: 'online' | 'away' }
export function Avatar({ name, src, size = 'md', status }: AvatarProps) {
  const initials = name.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase();
  const sizeClass = size === 'sm' ? 'size-7 text-[9px]' : size === 'lg' ? 'size-12 text-sm' : 'size-9 text-[11px]';
  return <span className={`relative inline-flex shrink-0 items-center justify-center rounded-full bg-[linear-gradient(145deg,#FFF4ED,#FFD7C2)] font-bold text-[var(--ch-brand)] ${sizeClass}`} aria-label={name}>{src ? <img src={src} alt="" className="size-full rounded-full object-cover" /> : initials}{status && <span aria-label={status} className={`absolute bottom-0 right-0 size-2.5 rounded-full border-2 border-white ${status === 'online' ? 'bg-[var(--ch-success)]' : 'bg-[var(--ch-warning)]'}`} />}</span>;
}
