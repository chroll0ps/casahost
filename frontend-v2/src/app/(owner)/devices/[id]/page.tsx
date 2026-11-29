'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { OwnerState } from '@/components/owner/OwnerUI';

/** Legacy deep links remain safe while device controls live exclusively in the directory. */
export default function DeviceDetailsRedirectPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = String(params?.id ?? '');

  useEffect(() => {
    router.replace(id ? `/devices?device=${encodeURIComponent(id)}#device-control-${encodeURIComponent(id)}` : '/devices');
  }, [id, router]);

  return <OwnerState type="loading" title="Opening device controls" message="Taking you to the device directory." />;
}
