'use client';

import { CircleOff } from 'lucide-react';

export function FeatureNotConfigured({ title }: { title: string }) {
  return <div className="flex min-h-[360px] flex-col items-center justify-center rounded-3xl border border-dashed border-gray-300 bg-white p-10 text-center"><CircleOff className="h-10 w-10 text-gray-400" /><h1 className="mt-4 text-xl font-bold text-gray-900">{title}</h1><p className="mt-2 max-w-md text-sm text-gray-500">This area will appear when the service is available.</p></div>;
}
