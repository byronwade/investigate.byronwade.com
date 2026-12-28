import { createFileRoute, notFound } from '@tanstack/react-router';
import { getMediaWorkbench } from '#/features/console/data/agency-getters';
import { MediaWorkbenchPage } from '#/features/console/pages/media-workbench-page';
import { consoleHead } from '#/features/console/route-meta';

export const Route = createFileRoute('/console/_workspace/media/audio-examination')({
  component: Page,
  loader: () => getMediaWorkbench('audio-examination')?.title ?? 'audio-examination',
  head: consoleHead,
});

function Page() {
  const model = getMediaWorkbench('audio-examination');
  if (!model) {
    throw notFound();
  }
  return <MediaWorkbenchPage model={model} />;
}
