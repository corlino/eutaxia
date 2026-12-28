declare global {
  /** Whether this is the public site. Set in vite.config.ts. */
  const __LIVE__: boolean;
  interface Window {
    va?: (...message: unknown[]) => void;
    vaq?: unknown[][];
  }
}

/**
 * Counts one opening of the library with Vercel Web Analytics. Vercel serves the script from this site itself
 * once Web Analytics is switched on in the project. Only the bare address is sent, never what follows the "?".
 */
export function countVisit() {
  window.va = (...message) => void (window.vaq ??= []).push(message);
  window.va('beforeSend', (event: { url: string }) => ({ ...event, url: `${location.origin}/` }));
  const script = document.createElement('script');
  script.src = '/_vercel/insights/script.js';
  script.defer = true;
  document.head.append(script);
}
