import { createFileRoute, notFound } from '@tanstack/react-router';
import { getMediaWorkbench } from '#/features/console/data/agency-getters';
import { MediaWorkbenchPage } from '#/features/console/pages/media-workbench-page';
import { consoleHead } from '#/features/console/route-meta';

export const Route = createFileRoute('/console/_workspace/media/photo-canvas')({
  component: Page,
  loader: () => getMediaWorkbench('photo-canvas')?.title ?? 'photo-canvas',
  head: consoleHead,
});

function Page() {
  const model = getMediaWorkbench('photo-canvas');
  if (!model) {
    throw notFound();
  }
  return <MediaWorkbenchPage model={model} />;
}
