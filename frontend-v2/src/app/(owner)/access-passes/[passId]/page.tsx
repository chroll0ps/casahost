'use client';
import { use } from 'react';
import { AccessPassDetails } from '@/components/guest-access/AccessPassDetails';
export default function AccessPassDetailsPage({ params }: { params: Promise<{ passId: string }> }) { return <AccessPassDetails passId={use(params).passId} />; }
