import { useQueryClient } from '@tanstack/react-query';
import { renderToString } from 'react-dom/server';
import { expect, it } from 'vitest';
import { AppQueryProvider } from './root-provider';

function CacheProbe({ value }: { value: string }) {
  const client = useQueryClient();
  const key = ['test-status'];
  if (!client.getQueryData(key)) client.setQueryData(key, value);
  return <output>{client.getQueryData<string>(key)}</output>;
}

it('isolates query data between two renders in the same server process', () => {
  const render = (value: string) =>
    renderToString(
      <AppQueryProvider>
        <CacheProbe value={value} />
      </AppQueryProvider>,
    );
  expect(render('first')).toContain('first');
  expect(render('second')).toContain('second');
});
