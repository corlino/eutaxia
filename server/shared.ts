import { z } from 'zod';

// Zod otherwise builds code from text to go faster, which the site's security policy forbids.
z.config({ jitless: true });

/**
 * What may be saved, checked by the API and followed by the game.
 * Files in server/ import each other with .js endings, which Vercel needs.
 */
export const LIMITS = {
  nameLength: 30,
  messageLength: 1000,
  /** One saved drawing. Longer ones are sent in several parts. */
  strokes: 200,
  points: 2500,
  /** Whole numbers of 2 mm, so 15 m from the centre of a room: the far end of a bridge. */
  furthest: 7500,
  /** Line widths, in tenths of 2 mm: 2 mm to 2 cm. */
  widths: { least: 10, most: 100 },
  drawingsPerPage: 100,
  /** The most in one reply about many rooms. Vercel allows 4.5 MB, and lines take up to twice their stored size when sent. */
  together: { drawings: 500, bytes: 1_200_000 },
  /** Rooms in one request. Each name is 65 characters, so this keeps addresses well under Vercel's limit of 14 KB. */
  roomsAtOnce: 100,
  /** The forum shows only this many, the latest. */
  postsShown: 20,
  /** Most saves from one connection in each window. */
  rate: {
    // A drawing is saved every 30 seconds while it goes on, in one part for each surface. Friends can share a connection.
    drawing: { most: 300, minutes: 10 },
    post: { most: 8, minutes: 10 },
    code: { most: 60, minutes: 10 },
    admin: { most: 10, minutes: 15 },
  },
} as const;

export const SURFACES = [
  'floor', 'ceiling', 'desk', 'wall-0', 'wall-1', 'wall-2', 'wall-3', 'wall-4', 'wall-5', 'bridge-0', 'bridge-1', 'bridge-2',
  'outer-0', 'outer-1', 'outer-2', 'outer-3', 'outer-4', 'outer-5',
  // Added after the first drawings were saved. Add more at the end, and never rename or remove one.
  'desk-right', 'desk-left', 'desk-front', 'desk-back', 'desk-leg-front', 'desk-leg-back', 'desk-inner-right', 'desk-inner-left',
  'frame-0', 'frame-1', 'frame-2', 'frame-3', 'frame-4', 'frame-5',
] as const;
export type Surface = (typeof SURFACES)[number];

export const roomKeySchema = z.string().regex(/^[0-9a-f]{64}$/);
export const roomKeysSchema = z.array(roomKeySchema).min(1).max(LIMITS.roomsAtOnce);
/** Rooms wanted whole, and rooms whose inner walls and desks cannot be seen from where the player is. */
export const aroundSchema = z.strictObject({ rooms: z.array(roomKeySchema), outside: z.array(roomKeySchema) })
  .refine(({ rooms, outside }) => rooms.length + outside.length >= 1 && rooms.length + outside.length <= LIMITS.roomsAtOnce, 'Ask for 1 to 100 rooms.');
export const idSchema = z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

/** Each stroke is u, v, u, v ... along its surface. */
const strokeSchema = z.array(z.int().min(-LIMITS.furthest).max(LIMITS.furthest)).min(2).max(LIMITS.points * 2)
  .refine((stroke) => stroke.length % 2 === 0, 'A stroke needs pairs of numbers.');

export const drawingSchema = z.strictObject({
  room: roomKeySchema,
  surface: z.enum(SURFACES),
  strokes: z.array(strokeSchema).min(1).max(LIMITS.strokes)
    .refine((strokes) => strokes.reduce((n, s) => n + s.length / 2, 0) <= LIMITS.points, 'That drawing is too long.'),
  /** One for each point of each stroke. Left out, every line is the usual width. */
  widths: z.array(z.array(z.int().min(LIMITS.widths.least).max(LIMITS.widths.most)).max(LIMITS.points)).max(LIMITS.strokes).optional(),
}).refine(({ strokes, widths }) => !widths || (widths.length === strokes.length && widths.every((each, i) => each.length === strokes[i]!.length / 2)), 'Each point needs one width.');

// Invisible control characters are refused. Line breaks are fine in messages.
const readable = /^[^\p{Cc}\p{Cf}]*$/u;
export const postSchema = z.strictObject({
  name: z.string().trim().min(1).max(LIMITS.nameLength).regex(readable),
  message: z.string().trim().min(1).max(LIMITS.messageLength)
    .refine((text) => /^[^\p{Cc}]*$/u.test(text.replaceAll('\n', '')), 'That message has characters that cannot be shown.'),
});

const seedSchema = z.tuple([0, 1, 2, 3].map(() => z.int().min(-(2 ** 31)).max(2 ** 32 - 1)) as [z.ZodInt, z.ZodInt, z.ZodInt, z.ZodInt]);
const wholeSchema = z.string().regex(/^(0|-?[1-9]\d{0,999})$/);
const stepSchema = z.int().min(-1e9).max(1e9);

export const locationSchema = z.strictObject({
  origin: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('place'), floor: wholeSchema, q: wholeSchema, r: wholeSchema }),
    z.strictObject({ kind: z.literal('text'), phrase: z.string().regex(/^[A-Z .,]{1,3200}$/), seed: seedSchema }),
    z.strictObject({ kind: z.literal('title'), title: z.string().regex(/^[A-Z ]{1,10}$/), seed: seedSchema }),
  ]),
  steps: z.strictObject({ floor: stepSchema, q: stepSchema, r: stepSchema }),
  slot: z.int().min(0).max(671).optional(),
  page: z.int().min(1).max(410).optional(),
});

/** No I, L, O or U, which are easy to misread. */
export const CODE_LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const codeSchema = z.string().regex(new RegExp(`^[${CODE_LETTERS}]{8}$`));

export const hideSchema = z.strictObject({ kind: z.enum(['drawing', 'post']), id: z.int().min(1), hidden: z.boolean() });

export interface Drawing {
  id: number;
  surface: Surface;
  strokes: number[][];
  widths?: number[][];
}
export interface Post {
  id: number;
  name: string;
  message: string;
  at: string;
}
export type AdminItem = { id: number; at: string; hidden: boolean } & ({ kind: 'post'; name: string; message: string } | { kind: 'drawing'; room: string; surface: Surface; strokes: number[][]; widths?: number[][] });
