import { createFileRoute, notFound } from '@tanstack/react-router';
import { getMediaWorkbench } from '#/features/console/data/agency-getters';
import { MediaWorkbenchPage } from '#/features/console/pages/media-workbench-page';
import { consoleHead } from '#/features/console/route-meta';

export const Route = createFileRoute('/console/_workspace/media/video-review')({
  component: Page,
  loader: () => getMediaWorkbench('video-review')?.title ?? 'video-review',
  head: consoleHead,
});

function Page() {
  const model = getMediaWorkbench('video-review');
  if (!model) {
    throw notFound();
  }
  return <MediaWorkbenchPage model={model} />;
}
