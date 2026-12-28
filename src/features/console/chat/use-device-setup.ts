import { useEffect, useRef, useState } from 'react';
import { useConsoleToast } from '#/features/console/ui/console-toast';
import { deviceStatus, prepareDevice } from './device';

export function useDeviceSetup() {
  const { push } = useConsoleToast();
  const [status, setStatus] = useState<Awaited<ReturnType<typeof deviceStatus>>>('unavailable');
  const [progress, setProgress] = useState<number | null>(null);
  const current = useRef<AbortController | null>(null);

  useEffect(() => {
    let mounted = true;
    void deviceStatus().then((value) => {
      if (mounted) setStatus(value);
    });
    return () => {
      mounted = false;
      current.current?.abort();
      current.current = null;
    };
  }, []);

  function cancel() {
    current.current?.abort();
    current.current = null;
    setProgress(null);
  }

  async function start() {
    if (current.current || status === 'available' || status === 'unavailable') return;
    const controller = new AbortController();
    current.current = controller;
    setProgress(0);
    try {
      await prepareDevice(controller.signal, setProgress);
      if (controller.signal.aborted) return;
      setStatus('available');
      push('On-device AI is ready. Select it in the composer.', 'ok');
    } catch {
      if (!controller.signal.aborted) push('Setup failed. Case search is still available.', 'warn');
    } finally {
      if (current.current === controller) cancel();
    }
  }
  return { status, progress, start, cancel };
}
