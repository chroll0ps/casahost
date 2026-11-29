'use client';

import { useParams, useRouter } from 'next/navigation';
import { ApiError } from '@/lib/api/client';
import { SceneForm } from '@/components/scenes/SceneForm';
import { useScene, useUpdateScene } from '@/hooks/useScenes';
import { UpdateSceneRequest } from '@/types/scene';
import { OwnerState } from '@/components/owner/OwnerUI';
import { usePermissions } from '@/hooks/usePermissions';
import { canManageSceneInUi } from '@/lib/auth/scene-permissions';

export default function EditScenePage() {
  const { id } = useParams<{ id: string }>();
  const sceneId = String(id ?? '');
  const router = useRouter();
  const { context } = usePermissions();
  const query = useScene(sceneId);
  const mutation = useUpdateScene(sceneId);
  if (query.isLoading) return <OwnerState type="loading" title="Loading scene" message="Preparing the latest editable scene definition." />;
  if (query.error || !query.data) return <OwnerState type="error" title="Scene unavailable" message={query.error?.message ?? 'Scene not found.'} onRetry={() => query.refetch()} />;
  if (!canManageSceneInUi(context, query.data.id)) return <OwnerState type="error" title="Scene management unavailable" message="Your account can view this scene but cannot edit it." onRetry={() => router.push(`/scenes/${query.data.id}`)} />;
  const conflict = mutation.error instanceof ApiError && mutation.error.status === 409;
  return <><SceneForm mode="edit" initialScene={query.data} isSubmitting={mutation.isPending} onSubmit={(request) => mutation.mutate(request as UpdateSceneRequest, { onSuccess: (scene) => router.push(`/scenes/${scene.id}`) })} />{conflict ? <div role="alert" className="fixed bottom-5 right-5 z-20 max-w-sm rounded-2xl border border-[#F2D1B1] bg-[#FFF9F1] p-4 text-xs text-[#8E6B3A] shadow-lg"><p className="font-semibold text-[#6D4A19]">Couldn’t save your changes.</p><p className="mt-1">Someone updated this scene while you were editing. Load the latest version to continue.</p><button type="button" onClick={() => query.refetch()} className="mt-3 rounded-xl bg-[#5B54E8] px-3 py-2 text-[11px] font-semibold text-white">Load latest version</button></div> : null}</>;
}
