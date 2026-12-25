import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';

// ?admin opens the private hide page, and ?bench the address test page.
const options = new URLSearchParams(location.search);
const Page = options.has('admin')
  ? lazy(() => import('./admin/Admin.tsx').then((m) => ({ default: m.Admin })))
  : options.has('bench')
    ? lazy(() => import('./bench/Bench.tsx').then((m) => ({ default: m.Bench })))
    : lazy(() => import('./game/Game.tsx').then((m) => ({ default: m.Game })));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense>
      <Page />
    </Suspense>
  </StrictMode>,
);
