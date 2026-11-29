'use client';

import { use } from 'react';
import { AccessPassEditForm } from '@/components/guest-access/GuestAccessEdit';

export default function AccessPassEditPage({ params }: { params: Promise<{ passId: string }> }) {
  return <AccessPassEditForm passId={use(params).passId} />;
}
