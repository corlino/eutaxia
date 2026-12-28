import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { countVisit } from './count.ts';

// ?admin opens the private hide page, and ?bench the address test page.
const options = new URLSearchParams(location.search);
const Page = options.has('admin')
  ? lazy(() => import('./admin/Admin.tsx').then((m) => ({ default: m.Admin })))
  : options.has('bench')
    ? lazy(() => import('./bench/Bench.tsx').then((m) => ({ default: m.Bench })))
    : lazy(() => import('./game/Game.tsx').then((m) => ({ default: m.Game })));

// Only players on the public site are counted, not the private pages or testing.
if (__LIVE__ && !['admin', 'bench', 'debug'].some((name) => options.has(name))) countVisit();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense>
      <Page />
    </Suspense>
  </StrictMode>,
);
