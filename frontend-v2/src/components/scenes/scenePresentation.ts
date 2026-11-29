type ScenePresentationInput = { id: string; name: string; iconKey?: string | null };

const fallbackImages = ['/images/scene-living.png', '/images/scene-relax.png', '/images/villa-marrakech.png'];

/** Presentation-only mapping. Scene visuals never become backend business data. */
export function scenePresentationImage(scene: ScenePresentationInput): string {
  const key = `${scene.iconKey ?? ''} ${scene.name}`.toLowerCase();
  if (key.includes('movie')) return '/images/scene-movie.png';
  if (key.includes('night') || key.includes('sleep')) return '/images/scene-bedroom.png';
  if (key.includes('morning') || key.includes('welcome')) return '/images/scene-living.png';
  if (key.includes('relax')) return '/images/scene-relax.png';
  if (key.includes('away')) return '/images/villa-marrakech.png';
  if (key.includes('off')) return '/images/scene-neutral.png';
  let hash = 0;
  for (let index = 0; index < scene.id.length; index += 1) hash = (hash * 31 + scene.id.charCodeAt(index)) | 0;
  return fallbackImages[Math.abs(hash) % fallbackImages.length];
}
