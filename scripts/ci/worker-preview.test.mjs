import { readConfigFile, sys } from 'typescript';
import { expect, it } from 'vitest';

it('configures Cloudflare branch previews and keeps Worker assets at the top level', () => {
  const { config, error } = readConfigFile('wrangler.jsonc', sys.readFile);
  expect(error).toBeUndefined();
  expect(config.previews).toBeDefined();
  expect(config.previews).toBeTypeOf('object');
  expect(config.assets).toMatchObject({ binding: 'ASSETS', directory: '.output/public' });
});
