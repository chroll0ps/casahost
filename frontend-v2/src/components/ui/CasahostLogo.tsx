import React from "react";
import { cn } from "@/lib/utils";

interface CasahostLogoProps {
  className?: string;
  showText?: boolean;
  textColor?: string;
  size?: number;
}

export function CasahostLogo({
  className,
  showText = true,
  textColor = "text-[#17191D]",
  size = 32,
}: CasahostLogoProps) {
  return (
    <div className={cn("flex items-center gap-2.5 select-none", className)}>
      <div
        style={{ width: size, height: size }}
        className="relative flex shrink-0 items-center justify-center"
      >
        <svg
          viewBox="0 0 48 48"
          fill="none"
          aria-hidden="true"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="w-full h-full"
        >
          <circle cx="24" cy="24" r="14" fill="#5b45ee" />
          <path d="M13.7 16.1c3.7-4.1 9.1-6.2 14.6-5.7 3.1.3 5.9 1.3 8.3 3" stroke="#8a82ff" strokeWidth="4.6" />
          <path d="M7.3 28.5c4.1-3.9 9.7-6.2 16.4-6.4 7.5-.2 13.8 2.1 18.2 6.1" stroke="#6c5cf4" strokeWidth="5.8" />
          <path d="M15.5 33.3c4.5 3.8 10.9 4.9 16.4 2.8" stroke="#4538cb" strokeWidth="3.8" />
        </svg>
      </div>
      {showText && (
        <span
          className={cn(
            "text-xl font-bold tracking-tight",
            textColor
          )}
        >
          Casahost
        </span>
      )}
    </div>
  );
}
