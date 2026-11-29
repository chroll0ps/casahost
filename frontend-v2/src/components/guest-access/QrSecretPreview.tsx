'use client';

import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';

export function QrSecretPreview({ value }: { value: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    if (!canvasRef.current) return;
    QRCode.toCanvas(canvasRef.current, value, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 220,
      color: { dark: '#17191D', light: '#FFFFFF' },
    }).catch(() => {
      if (!cancelled) setError('QR preview unavailable. Copy the one-time presentation value instead.');
    });
    return () => { cancelled = true; };
  }, [value]);

  if (error) return <p role="status" className="rounded-xl bg-white p-4 text-xs text-[#777B91]">{error}</p>;
  return <div className="mx-auto inline-flex rounded-2xl bg-white p-3 shadow-[0_8px_24px_rgba(20,22,42,0.08)]"><canvas ref={canvasRef} aria-label="One-time QR credential preview" /></div>;
}
