import React, { useState } from "react";
import { Lock, X, AlertTriangle } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";

interface StepUpAuthDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  title?: string;
  description?: string;
}

export function StepUpAuthDialog({ 
  isOpen, 
  onClose, 
  onSuccess,
  title = "Security Verification Required",
  description = "This is a highly sensitive action. Please enter your 4-digit security PIN to proceed."
}: StepUpAuthDialogProps) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    
    if (pin.length !== 4) {
      setError("PIN must be exactly 4 digits.");
      return;
    }

    setIsVerifying(true);
    
    // MOCK VERIFICATION
    setTimeout(() => {
      setIsVerifying(false);
      if (pin === "1234") {
        onSuccess();
      } else {
        setError("Invalid PIN. Please try again. (Hint: use 1234)");
      }
    }, 800);
  };

  return (
    <Dialog.Root open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <Dialog.Content className="fixed left-[50%] top-[50%] z-50 grid w-full max-w-md translate-x-[-50%] translate-y-[-50%] gap-4 bg-white dark:bg-[#1A1C20] border border-gray-200 dark:border-[#2A2E35] p-6 shadow-2xl rounded-2xl duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%]">
          <div className="flex flex-col space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FFF4ED] dark:bg-[#FF5A0A]/10">
                  <Lock className="h-5 w-5 text-[#FF5A0A]" />
                </div>
                <Dialog.Title className="text-lg font-semibold text-[#17191D] dark:text-white">
                  {title}
                </Dialog.Title>
              </div>
              <Dialog.Close asChild>
                <button className="rounded-full p-2 hover:bg-gray-100 dark:hover:bg-[#2A2E35] transition-colors focus:outline-none focus:ring-2 focus:ring-[#FF5A0A] focus:ring-offset-2">
                  <X className="h-4 w-4 text-gray-500 dark:text-gray-400" />
                  <span className="sr-only">Close</span>
                </button>
              </Dialog.Close>
            </div>
            
            <Dialog.Description className="text-sm text-[#717784] dark:text-[#A0A5B0]">
              {description}
            </Dialog.Description>

            <form onSubmit={handleSubmit} className="space-y-6 pt-2">
              <div className="space-y-2">
                <div className="flex justify-center">
                  <input
                    type="password"
                    maxLength={4}
                    aria-label="4-digit security PIN"
                    aria-invalid={!!error}
                    aria-describedby={error ? "stepup-pin-error" : undefined}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                    className="w-32 text-center text-3xl tracking-[0.5em] font-mono bg-gray-50 dark:bg-[#0D0E12] border border-gray-200 dark:border-[#2A2E35] rounded-xl py-3 text-[#17191D] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FF5A0A] focus:border-transparent transition-all"
                    placeholder="••••"
                    autoFocus
                  />
                </div>
                {error && (
                  <div id="stepup-pin-error" role="alert" className="flex items-center justify-center space-x-1.5 text-red-500 text-sm mt-2">
                    <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}
              </div>

              <div className="flex justify-end space-x-3">
                <Dialog.Close asChild>
                  <button 
                    type="button"
                    className="px-4 py-2 rounded-lg text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-[#2A2E35] transition-colors focus:outline-none focus:ring-2 focus:ring-[#FF5A0A] focus:ring-offset-2"
                  >
                    Cancel
                  </button>
                </Dialog.Close>
                <button
                  type="submit"
                  disabled={isVerifying || pin.length !== 4}
                  className="px-6 py-2 rounded-lg text-sm font-medium text-white bg-[#FF5A0A] hover:bg-[#FF6A00] transition-colors focus:outline-none focus:ring-2 focus:ring-[#FF5A0A] focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center min-w-[100px]"
                >
                  {isVerifying ? (
                    <div className="h-4 w-4 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                  ) : (
                    "Verify"
                  )}
                </button>
              </div>
            </form>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
