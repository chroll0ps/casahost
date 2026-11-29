'use client';

import { use } from 'react';
import { GuestEditForm } from '@/components/guest-access/GuestAccessEdit';

export default function GuestEditPage({ params }: { params: Promise<{ guestId: string }> }) {
  return <GuestEditForm guestId={use(params).guestId} />;
}
