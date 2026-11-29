'use client';
import { use } from 'react';
import { CredentialManagementReference } from '@/components/guest-access/GuestAccessReferenceCredentials';
export default function CredentialHistoryPage({ params }: { params: Promise<{ passId: string }> }) { return <CredentialManagementReference passId={use(params).passId} historyOnly />; }
