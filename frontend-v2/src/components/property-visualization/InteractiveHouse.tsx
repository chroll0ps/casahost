'use client';

import React from 'react';
import { cn } from '@/lib/utils';

interface InteractiveHouseProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  className?: string;
}

export function InteractiveHouse({ className, ...props }: InteractiveHouseProps) {
  return (
    <div className={cn("relative flex h-full min-h-0 w-full items-center justify-center overflow-hidden", className)}>
      <img src="/images/casahost-house-interactive.svg" alt="Casahost property overview" className="h-full w-full object-contain" {...props} />
    </div>
  );
}
