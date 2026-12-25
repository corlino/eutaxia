import { useEffect, useState } from 'react';
import type { Location } from '../engine/location.ts';
import { ApiError } from './api.ts';
import { shareText } from './codes.ts';

/** Copies a location. If the browser blocks the clipboard, the text is shown to copy by hand. */
export function Copy({ location }: { location: Location }) {
  const [note, setNote] = useState('');
  useEffect(() => setNote(''), [location]);
  const copy = async () => {
    let text = '';
    try {
      text = await shareText(location);
      await navigator.clipboard.writeText(text);
      setNote(`Copied ${text}`);
    } catch (error) {
      setNote(text ? `Copy this: ${text}` : error instanceof ApiError ? error.message : 'This location could not be copied.');
    }
  };
  return (
    <span className="copy">
      <button type="button" aria-label="Copy location" title="Copy location" onClick={() => void copy()}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="6" y="6" width="9" height="9" rx="1" />
          <path d="M12 6V3H3v9h3" />
        </svg>
      </button>
      <span role="status">{note}</span>
    </span>
  );
}
