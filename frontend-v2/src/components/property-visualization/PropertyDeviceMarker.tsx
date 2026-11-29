'use client';

import React from 'react';
import { useDevice } from '@/hooks/useDevices';
import { ShieldCheck, Zap, Camera, Thermometer, AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { usePermissions } from '@/hooks/usePermissions';

interface PropertyDeviceMarkerProps {
  deviceId: string;
  icon: 'shield' | 'zap' | 'camera' | 'thermometer';
  position: { top?: string; left?: string; right?: string; bottom?: string };
  delay?: string;
}

export function PropertyDeviceMarker({ deviceId, icon, position, delay }: PropertyDeviceMarkerProps) {
  const { data: device, isLoading } = useDevice(deviceId);
  const { canViewDevice, canControlDevice } = usePermissions();

  if (isLoading) return null;
  
  // If the device is not found, or the user is not authorized to view it, render nothing.
  if (!device || !canViewDevice(device)) {
    return null;
  }

  const isOnline = device.status === 'online';
  const hasError = !isOnline;
  const canControl = typeof canControlDevice === 'function' ? canControlDevice(device) : false;

  const accessibleLabel = `${device.name} — ${isOnline ? 'Online' : 'Offline'}${
    device.properties?.power !== undefined ? ` — Power ${device.properties.power ? 'on' : 'off'}` : ''
  }${device.properties?.temperature !== undefined ? ` — ${device.properties.temperature}°` : ''}${
    canControl ? '' : ' (View only)'
  }`;

  const getIcon = () => {
    if (hasError) return <AlertTriangle className="h-4 w-4 text-red-500" aria-hidden="true" />;
    
    switch (icon) {
      case 'shield': return <ShieldCheck className="h-4 w-4 text-[#4F46E5]" aria-hidden="true" />;
      case 'zap': return <Zap className={cn("h-4 w-4", device.properties?.power ? "text-amber-500" : "text-gray-400")} aria-hidden="true" />;
      case 'camera': return <Camera className="h-4 w-4 text-emerald-500" aria-hidden="true" />;
      case 'thermometer': return <Thermometer className="h-4 w-4 text-rose-500" aria-hidden="true" />;
    }
  };

  const content = (
    <>
      {getIcon()}
      {/* Tooltip to show real-time state on hover and keyboard focus */}
      <span 
        role="tooltip"
        className="absolute -top-8 left-1/2 -translate-x-1/2 bg-gray-900 text-white text-[10px] font-bold px-2 py-1 rounded opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity whitespace-nowrap pointer-events-none shadow-md z-30"
      >
        {device.name} {hasError ? '(Offline)' : device.properties?.power !== undefined ? `(Power: ${device.properties.power ? 'ON' : 'OFF'})` : ''}
      </span>
    </>
  );

  const sharedClasses = cn(
    "group absolute bg-white rounded-full p-2.5 shadow-lg border border-gray-100 flex items-center justify-center transition-all duration-300 min-w-[36px] min-h-[36px]",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#4F46E5]",
    hasError ? "motion-safe:animate-pulse border-red-200 bg-red-50" : "motion-safe:animate-bounce-slow"
  );

  if (canControl) {
    return (
      <button 
        type="button"
        aria-label={accessibleLabel}
        className={cn(sharedClasses, "cursor-pointer hover:scale-105 active:scale-95")}
        style={{ ...position, animationDelay: delay }}
      >
        {content}
      </button>
    );
  }

  return (
    <div 
      aria-label={accessibleLabel}
      className={sharedClasses}
      style={{ ...position, animationDelay: delay }}
    >
      {content}
    </div>
  );
}
