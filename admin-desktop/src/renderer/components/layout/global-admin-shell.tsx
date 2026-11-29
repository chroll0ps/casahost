import { useState } from 'react';
import { Outlet } from 'react-router-dom';

import { GlobalCommandPalette } from './global-command-palette';
import { Sidebar } from './sidebar';
import './global-admin-shell.css';

export function GlobalAdminShell() {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <GlobalCommandPalette>
      <div className={`global-admin-shell ${collapsed ? 'global-admin-shell--collapsed' : ''}`}>
        <Sidebar activeItem="Overview" collapsed={collapsed} onToggle={() => setCollapsed((value) => !value)} />
        <div className="global-admin-shell__content">
          <Outlet />
        </div>
      </div>
    </GlobalCommandPalette>
  );
}
