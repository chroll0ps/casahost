import { MoreHorizontal } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface ActionMenuItem {
  readonly label: string;
  readonly icon?: React.ComponentType<{ size?: number }>;
  readonly danger?: boolean;
  readonly onClick: () => void;
}

export function ActionsDropdown({
  items,
  align = 'right',
  ariaLabel = 'Actions menu',
}: {
  readonly items: readonly ActionMenuItem[];
  readonly align?: 'left' | 'right';
  readonly ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const updatePosition = useCallback(() => {
    if (triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const menuWidth = 160;
      const left = align === 'right' ? rect.right - menuWidth : rect.left;
      setCoords({
        top: rect.bottom + 4,
        left: Math.max(8, Math.min(window.innerWidth - menuWidth - 8, left)),
      });
    }
  }, [align]);

  useEffect(() => {
    if (!open) return undefined;
    updatePosition();

    const handleScrollOrResize = () => {
      updatePosition();
    };

    const handleClickOutside = (event: MouseEvent) => {
      if (
        triggerRef.current &&
        !triggerRef.current.contains(event.target as Node) &&
        menuRef.current &&
        !menuRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, updatePosition]);

  return (
    <div className="actions-dropdown-wrapper" style={{ position: 'relative', display: 'inline-block' }}>
      <button
        ref={triggerRef}
        type="button"
        className="actions-trigger-button"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 28,
          height: 28,
          borderRadius: 6,
          border: '1px solid #e6e8ec',
          background: open ? '#f0f1f3' : '#ffffff',
          color: '#17191d',
          cursor: 'pointer',
          transition: 'all 0.15s ease',
          outline: 'none',
        }}
      >
        <MoreHorizontal size={14} />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="actions-dropdown-menu"
            role="menu"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: 160,
              background: '#ffffff',
              border: '1px solid #e6e8ec',
              borderRadius: 8,
              boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.12), 0 4px 6px -2px rgba(0, 0, 0, 0.05)',
              zIndex: 99999,
              padding: '4px 0',
              overflow: 'hidden',
            }}
          >
            {items.map((item, idx) => {
              const IconComponent = item.icon;
              const isDanger = item.danger;
              return (
                <button
                  key={idx}
                  type="button"
                  role="menuitem"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpen(false);
                    item.onClick();
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    width: '100%',
                    padding: '7px 12px',
                    fontSize: 12,
                    fontWeight: 500,
                    color: isDanger ? '#ef4444' : '#17191d',
                    background: 'transparent',
                    border: 'none',
                    textAlign: 'left',
                    cursor: 'pointer',
                    transition: 'background 0.12s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = isDanger ? '#fff5f5' : '#f7f8fa';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent';
                  }}
                >
                  {IconComponent && <IconComponent size={14} />}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
}
