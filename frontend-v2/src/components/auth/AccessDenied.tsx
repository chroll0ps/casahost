import React from "react";
import { Lock } from "lucide-react";
import Link from "next/link";

interface AccessDeniedProps {
  title?: string;
  message?: string;
}

/**
 * Luxury fallback view for unauthorized routes or resource accesses.
 */
export function AccessDenied({ 
  title = "Access Restricted", 
  message = "You do not have the required permissions to view this resource." 
}: AccessDeniedProps) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[400px] w-full bg-white/50 dark:bg-[#1A1C20]/50 backdrop-blur-md rounded-2xl border border-gray-100 dark:border-[#2A2E35] p-8 text-center">
      <div className="h-16 w-16 rounded-full bg-[#FFF4ED] dark:bg-[#FF5A0A]/10 flex items-center justify-center mb-6">
        <Lock className="h-8 w-8 text-[#FF5A0A]" />
      </div>
      <h2 className="text-2xl font-semibold text-[#17191D] dark:text-white mb-2">{title}</h2>
      <p className="text-[#717784] dark:text-[#A0A5B0] max-w-md mb-8">
        {message}
      </p>
      <Link 
        href="/"
        className="px-6 py-2.5 bg-[#17191D] dark:bg-[#2A2E35] hover:bg-[#FF5A0A] dark:hover:bg-[#FF5A0A] text-white rounded-lg transition-colors font-medium"
      >
        Return to Dashboard
      </Link>
    </div>
  );
}
