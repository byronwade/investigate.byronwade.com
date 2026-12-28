import { afterEach, describe, expect, it, vi } from 'vitest';

import { caseSources } from './case-search';
import { deviceStatus, draftAnswer, prepareDevice } from './device';

const sources = caseSources('northridge').filter((s) => s.id === 'finding-2');

afterEach(() => vi.unstubAllGlobals());

describe('on-device drafting', () => {
  it('never requests a model download while checking availability or answering questions', async () => {
    const create = vi.fn();
    vi.stubGlobal('LanguageModel', { availability: async () => 'downloadable', create });
    expect(await deviceStatus()).toBe('downloadable');
    await expect(
      draftAnswer('Invoice?', sources, new AbortController().signal, vi.fn()),
    ).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });

  it('prepares the browser model without case content and releases the setup session', async () => {
    const destroy = vi.fn();
    const create = vi.fn(async () => ({ destroy }));
    vi.stubGlobal('LanguageModel', { availability: async () => 'downloadable', create });
    await prepareDevice(new AbortController().signal, vi.fn());
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ monitor: expect.any(Function) }));
    expect(create).not.toHaveBeenCalledWith(
      expect.objectContaining({ initialPrompts: expect.anything() }),
    );
    expect(destroy).toHaveBeenCalledOnce();
    const cancelled = new AbortController();
    cancelled.abort();
    await expect(prepareDevice(cancelled.signal, vi.fn())).rejects.toThrow();
    expect(create).toHaveBeenCalledOnce();
  });

  it('streams the selected records only, includes the question as data and releases its session', async () => {
    const destroy = vi.fn();
    const promptStreaming = vi.fn(
      () =>
        new ReadableStream<string>({
          start(controller) {
            controller.enqueue('An invoice');
            controller.enqueue(' was found.');
            controller.close();
          },
        }),
    );
    vi.stubGlobal('LanguageModel', {
      availability: async () => 'available',
      create: async () => ({ promptStreaming, destroy }),
    });
    const update = vi.fn();
    const signal = new AbortController().signal;
    expect(await draftAnswer('Which invoice?', sources, signal, update)).toBe(
      'An invoice was found.',
    );
    expect(update).toHaveBeenNthCalledWith(1, 'An invoice');
    const input = JSON.stringify(promptStreaming.mock.calls);
    expect(input).toContain('Which invoice?');
    expect(input).toContain('11 days');
    expect(input).not.toContain('Dunn');
    expect(destroy).toHaveBeenCalledOnce();
  });

  it('releases the model after a failed stream and ignores cancelled work', async () => {
    const destroy = vi.fn();
    const create = vi.fn(async () => ({
      destroy,
      promptStreaming: () => {
        throw new Error('offline');
      },
    }));
    vi.stubGlobal('LanguageModel', { availability: async () => 'available', create });
    const controller = new AbortController();
    await expect(draftAnswer('Why?', sources, controller.signal, vi.fn())).rejects.toThrow(
      'offline',
    );
    expect(destroy).toHaveBeenCalledOnce();
    controller.abort();
    await expect(draftAnswer('Why?', sources, controller.signal, vi.fn())).rejects.toThrow();
    expect(create).toHaveBeenCalledOnce();
  });
});
