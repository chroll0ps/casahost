import React from "react";

interface PermissionGateProps {
  allowed: boolean;
  fallback?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * A declarative component to conditionally render children based on a capability check.
 * Use this to wrap UI elements that should only be visible to authorized users.
 */
export function PermissionGate({ allowed, fallback = null, children }: PermissionGateProps) {
  if (!allowed) {
    return <>{fallback}</>;
  }

  return <>{children}</>;
}
