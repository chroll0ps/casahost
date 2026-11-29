'use client';

import { useEffect, useRef } from 'react';
import { CheckCircle2, Play, X } from 'lucide-react';
import { SceneDetail, SceneSummary } from '@/types/scene';
import { SceneIcon } from './SceneStatusBadge';
import { friendlyActionLabel } from './sceneLabels';

export function ExecuteSceneDialog({ scene, open, isExecuting, onClose, onConfirm }: { scene: SceneDetail | SceneSummary | null; open: boolean; isExecuting?: boolean; onClose: () => void; onConfirm: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    confirmRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')).filter((element) => !element.hasAttribute('disabled'));
      if (!focusable.length) return;
      const first = focusable[0]; const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open || !scene) return null;
  const actions = 'actions' in scene ? scene.actions : [];
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#191936]/30 p-4 backdrop-blur-sm" role="presentation"><div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="execute-scene-title" aria-describedby="execute-scene-description" className="w-full max-w-lg rounded-[24px] border border-[#E7E6F2] bg-white p-5 shadow-[0_24px_80px_rgba(36,35,86,0.24)]"><div className="flex items-start justify-between gap-4"><div className="flex items-center gap-3"><SceneIcon iconKey={scene.iconKey} /><div><h2 id="execute-scene-title" className="text-lg font-semibold text-[#14162A]">Run {scene.name}?</h2><p id="execute-scene-description" className="mt-1 text-xs text-[#777B91]">Your saved moments will come together in the order shown.</p></div></div><button type="button" onClick={onClose} aria-label="Close scene confirmation" className="flex h-8 w-8 items-center justify-center rounded-xl text-[#85899B] hover:bg-[#F5F5FA]"><X className="h-4 w-4" /></button></div><div className="mt-5 rounded-2xl bg-[#F8F8FD] p-3"><div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-[#697087]"><span>{'actions' in scene ? `${actions.length} moments` : `${scene.actionCount} moments`}</span><span className="text-[#514AE2]">{scene.propertyName || 'Your property'}</span></div>{actions.length ? <ol className="space-y-2">{actions.map((action, index) => <li key={`${action.deviceId}-${action.executionOrder}`} className="flex items-center gap-2.5 text-xs text-[#41465C]"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-[10px] font-semibold text-[#514AE2] shadow-sm">{index + 1}</span><span className="font-medium">{action.deviceDisplayName || action.deviceId}</span><span className="text-[#8A8EA2]">{friendlyActionLabel(action.capabilityCode)}</span>{!action.enabled ? <span className="text-[10px] text-[#B27B00]">Paused</span> : null}</li>)}</ol> : <p className="text-xs text-[#85899B]">Your home will prepare these moments before they begin.</p>}</div><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={onClose} className="rounded-xl border border-[#E5E6EF] px-4 py-2.5 text-xs font-semibold text-[#697087] hover:bg-[#FAFAFD]">Cancel</button><button ref={confirmRef} type="button" disabled={isExecuting || !scene.active} onClick={onConfirm} className="inline-flex items-center gap-2 rounded-xl bg-[#5B54E8] px-5 py-2.5 text-xs font-semibold text-white shadow-[0_8px_18px_rgba(91,84,226,0.2)] hover:bg-[#4F48D5] disabled:cursor-not-allowed disabled:opacity-50"><Play className="h-3.5 w-3.5 fill-current" />{isExecuting ? 'Starting…' : 'Run scene'}</button></div>{!scene.active ? <p className="mt-3 flex items-center justify-end gap-1.5 text-[11px] text-[#B27B00]"><CheckCircle2 className="h-3.5 w-3.5" />Activate this scene before running it.</p> : null}</div></div>;
}
