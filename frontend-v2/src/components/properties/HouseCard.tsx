import React from 'react';
import { House } from '@/types/domain';
import { MapPin, Shield, Lock, ShieldAlert, Star, ShieldCheck, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';
import Image from 'next/image';

interface HouseCardProps {
  house: House;
  isSelected?: boolean;
  onClick?: () => void;
}

export function HouseCard({ house, isSelected, onClick }: HouseCardProps) {
  const isOnline = house.status === 'active';
  
  return (
    <div 
      onClick={onClick}
      className={cn(
        "bg-white rounded-3xl p-3 shadow-sm border transition-all cursor-pointer relative group",
        isSelected 
          ? "border-[#4F46E5] ring-1 ring-[#4F46E5] shadow-md" 
          : "border-gray-100 hover:border-indigo-100 hover:shadow-md"
      )}
    >
      {/* Image Container */}
      <div className="relative w-full h-48 rounded-2xl overflow-hidden mb-4">
        <Image 
          src={house.imageUrl || '/images/villa-hero.png'} 
          alt={house.name}
          fill
          className="object-cover group-hover:scale-105 transition-transform duration-700"
        />
        
        {/* Selected Badge */}
        {isSelected && (
          <div className="absolute top-3 left-3 bg-white/90 backdrop-blur-md text-[#4F46E5] text-xs font-semibold px-3 py-1.5 rounded-full shadow-sm">
            Selected
          </div>
        )}

        {/* Favorite Button */}
        <button className="absolute top-3 right-3 w-8 h-8 bg-white/90 backdrop-blur-md rounded-full flex items-center justify-center text-gray-400 hover:text-amber-400 transition-colors shadow-sm">
          <Star className="h-4 w-4" />
        </button>
      </div>

      {/* Content */}
      <div className="px-2">
        {/* Header */}
        <div className="flex justify-between items-start mb-1">
          <h3 className="text-lg font-bold text-gray-900">{house.name}</h3>
          <div className="flex items-center gap-1.5 mt-1">
            <div className={cn("w-2 h-2 rounded-full", isOnline ? "bg-emerald-500" : "bg-gray-300")} />
            <span className={cn("text-xs font-medium", isOnline ? "text-emerald-600" : "text-gray-400")}>
              {isOnline ? 'Online' : 'Offline'}
            </span>
          </div>
        </div>

        {/* Location */}
        <div className="flex items-center gap-1.5 text-gray-500 mb-6">
          <MapPin className="h-3.5 w-3.5" />
          <span className="text-sm font-medium">{house.address}</span>
        </div>

        {/* Metrics Row */}
        <div className="flex items-center justify-between border-t border-b border-gray-50 py-4 mb-4">
          <div className="flex flex-col items-center flex-1 border-r border-gray-50">
            <span className="text-xl font-bold text-gray-900">{house.stats?.roomsTotal || 0}</span>
            <span className="text-xs font-medium text-gray-400 mt-0.5">Rooms</span>
          </div>
          <div className="flex flex-col items-center flex-1 border-r border-gray-50">
            <span className="text-xl font-bold text-gray-900">{house.stats?.devicesTotal || 0}</span>
            <span className="text-xs font-medium text-gray-400 mt-0.5">Devices</span>
          </div>
          <div className="flex flex-col items-center flex-1">
            <div className="flex items-baseline gap-1">
              <span className="text-xl font-bold text-gray-900">{house.stats?.energyToday || '-'}</span>
              <span className="text-xs font-semibold text-gray-400">kWh</span>
            </div>
            <span className="text-xs font-medium text-gray-400 mt-0.5">Today</span>
          </div>
        </div>

        {/* Security Status */}
        <div className="flex items-center justify-between px-1 mb-1">
          <div className="flex items-center gap-3">
            <div className={cn(
              "w-10 h-10 rounded-2xl flex items-center justify-center",
              house.stats?.securityStatus === 'Armed Away' ? 'bg-indigo-50 text-[#4F46E5]' : 
              house.stats?.securityStatus === 'Disarmed' ? 'bg-gray-50 text-gray-400' :
              'bg-emerald-50 text-emerald-500'
            )}>
              {house.stats?.securityStatus === 'Armed Away' ? <ShieldAlert className="h-5 w-5" /> : 
               house.stats?.securityStatus === 'Disarmed' ? <Shield className="h-5 w-5" /> :
               <ShieldCheck className="h-5 w-5" />}
            </div>
            <div>
              <div className="text-sm font-bold text-gray-900">{house.stats?.securityStatus || 'Unknown'}</div>
              <div className="text-xs font-medium text-gray-400 mt-0.5">
                {house.stats?.securityStatus === 'Disarmed' ? 'Security disabled' : 'All systems secure'}
              </div>
            </div>
          </div>
          <div className={cn(
            "w-8 h-8 rounded-full border-2 flex items-center justify-center",
            house.stats?.securityStatus === 'Disarmed' ? 'border-gray-200 text-gray-400' : 'border-emerald-500/20 text-emerald-500'
          )}>
            <Lock className="h-3.5 w-3.5" />
          </div>
        </div>
      </div>
    </div>
  );
}
