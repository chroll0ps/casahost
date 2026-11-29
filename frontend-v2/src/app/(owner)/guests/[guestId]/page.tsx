'use client';
import { use } from 'react';
import { GuestDetailsReference } from '@/components/guest-access/GuestAccessReferenceDetails';
export default function GuestDetailsPage({ params }: { params: Promise<{ guestId: string }> }) { return <GuestDetailsReference guestId={use(params).guestId} />; }
