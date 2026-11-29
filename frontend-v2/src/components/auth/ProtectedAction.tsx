import React, { useState } from "react";
import { usePermissions } from "@/hooks/usePermissions";
import { StepUpAuthDialog } from "./StepUpAuthDialog";

interface ProtectedActionProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  allowed: boolean;
  requireStepUp?: boolean;
  onAuthorizedAction: () => void;
  hideIfDenied?: boolean;
  children: React.ReactNode;
}

/**
 * A button component that disables itself (or hides) if the user lacks the required capability.
 * If requireStepUp is true, it will open the StepUpAuthDialog before executing the action.
 */
export function ProtectedAction({ 
  allowed, 
  requireStepUp = false, 
  onAuthorizedAction, 
  hideIfDenied = false,
  children,
  ...props
}: ProtectedActionProps) {
  const [isStepUpOpen, setIsStepUpOpen] = useState(false);

  if (!allowed && hideIfDenied) {
    return null;
  }

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (!allowed) return;

    if (requireStepUp) {
      setIsStepUpOpen(true);
    } else {
      onAuthorizedAction();
    }
  };

  return (
    <>
      <button 
        type={props.type || "button"}
        onClick={handleClick} 
        disabled={!allowed || props.disabled}
        aria-disabled={!allowed || props.disabled ? true : undefined}
        {...props}
      >
        {children}
      </button>

      {requireStepUp && (
        <StepUpAuthDialog 
          isOpen={isStepUpOpen}
          onClose={() => setIsStepUpOpen(false)}
          onSuccess={() => {
            setIsStepUpOpen(false);
            onAuthorizedAction();
          }}
        />
      )}
    </>
  );
}
