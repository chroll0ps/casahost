'use client';

import { useRouter } from 'next/navigation';
import { SceneForm } from '@/components/scenes/SceneForm';
import { useCreateScene } from '@/hooks/useScenes';
import { CreateSceneRequest } from '@/types/scene';
import { usePermissions } from '@/hooks/usePermissions';
import { canCreateSceneInUi } from '@/lib/auth/scene-permissions';
import { OwnerState } from '@/components/owner/OwnerUI';

export default function NewScenePage() {
  const router = useRouter();
  const { context } = usePermissions();
  const mutation = useCreateScene();
  if (!canCreateSceneInUi(context)) return <OwnerState type="error" title="Scene management unavailable" message="Your account cannot create scenes." onRetry={() => router.push('/scenes')} />;
  return <SceneForm mode="create" isSubmitting={mutation.isPending} onSubmit={(request) => mutation.mutate(request as CreateSceneRequest, { onSuccess: (scene) => router.push(`/scenes/${scene.id}`) })} />;
}
