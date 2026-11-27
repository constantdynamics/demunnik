/** PWA: offline after the first visit; a calm notice when a new version is ready. */
import { useEffect, useState } from 'react';
import { Button } from '../components/ui';

type UpdateFn = (reload?: boolean) => Promise<void>;

export function UpdatePrompt() {
  const [update, setUpdate] = useState<UpdateFn | null>(null);
  const [offlineReady, setOfflineReady] = useState(false);
  useEffect(() => {
    if (import.meta.env.DEV || !('serviceWorker' in navigator)) return;
    let cancelled = false;
    void import('virtual:pwa-register').then(({ registerSW }) => {
      if (cancelled) return;
      const fn = registerSW({
        onNeedRefresh() {
          setUpdate(() => fn);
        },
        onOfflineReady() {
          setOfflineReady(true);
          setTimeout(() => setOfflineReady(false), 4000);
        },
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);
  if (!update && !offlineReady) return null;
  return (
    <div
      role="status"
      className="safe-top fixed inset-x-3 top-2 z-50 mx-auto flex max-w-md items-center gap-3 rounded-ui border border-line bg-surface p-3 shadow-lg"
    >
      {update ? (
        <>
          <p className="flex-1">Er is een nieuwe versie van De Munnik.</p>
          <Button variant="primary" onClick={() => void update(true)}>
            Vernieuwen
          </Button>
        </>
      ) : (
        <p className="flex-1">De app werkt nu ook zonder internet.</p>
      )}
    </div>
  );
}
