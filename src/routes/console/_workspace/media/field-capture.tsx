import { createFileRoute, notFound } from '@tanstack/react-router';
import { getMediaWorkbench } from '#/features/console/data/agency-getters';
import { MediaWorkbenchPage } from '#/features/console/pages/media-workbench-page';
import { consoleHead } from '#/features/console/route-meta';

export const Route = createFileRoute('/console/_workspace/media/field-capture')({
  component: Page,
  loader: () => getMediaWorkbench('field-capture')?.title ?? 'field-capture',
  head: consoleHead,
});

function Page() {
  const model = getMediaWorkbench('field-capture');
  if (!model) {
    throw notFound();
  }
  return <MediaWorkbenchPage model={model} />;
}
