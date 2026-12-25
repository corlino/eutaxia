import { CODE_LETTERS } from '../../server/shared.ts';
import type { Location } from '../engine/location.ts';
import { library } from '../worker/library.ts';
import { api, ApiError } from './api.ts';

/** Short codes stand in for addresses too long to paste. They work for everyone, forever. */
export function readCode(input: string): string | null {
  const code = input.trim().toUpperCase().replace('-', '').replaceAll('O', '0').replace(/[IL]/g, '1');
  return code.length === 8 && [...code].every((c) => CODE_LETTERS.includes(c)) ? code : null;
}

export async function loadCode(code: string): Promise<Location | null> {
  try {
    return (await api.loadCode(code)).location;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** Codes already made since the page opened, so copying twice gives the same one. */
const made = new Map<string, string>();

/** The text to share for a location: the address itself when short, otherwise a code. */
export async function shareText(location: Location): Promise<string> {
  const { plain } = await library.describe(location);
  if (plain) return plain;
  const id = JSON.stringify(location);
  const code = made.get(id) ?? (await api.saveCode(location)).code;
  made.set(id, code);
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}
