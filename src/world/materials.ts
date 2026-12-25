/** Everything the library is made of. The numbers are stored with each corner of each shape. */
export const M = {
  sandstone: 0, limestone: 1, floor: 2, walnut: 3, bronze: 4, jade: 5, tile: 6, cane: 7, casing: 8,
  /** A whole bookcase drawn as a pattern, for rooms too far away to show single books. */
  shelves: 9,
  screen: 10, amber: 11, olive: 12,
} as const;
export type Material = (typeof M)[keyof typeof M];

/** Darkest and lightest base colour, from the art direction, and how much each catches a lamp. */
export const LOOKS: Record<Material, { dark: string; light: string; gloss: number }> = {
  [M.sandstone]: { dark: '#A08A70', light: '#CDB696', gloss: 0 },
  [M.limestone]: { dark: '#A79C88', light: '#CFC5B0', gloss: 0 },
  [M.floor]: { dark: '#5F574E', light: '#857B6F', gloss: 0.35 },
  [M.walnut]: { dark: '#2A1A10', light: '#553722', gloss: 0.25 },
  [M.bronze]: { dark: '#4A3A28', light: '#70583A', gloss: 0.5 },
  [M.jade]: { dark: '#5C7566', light: '#8AA08C', gloss: 0.15 },
  [M.tile]: { dark: '#363229', light: '#5A5A48', gloss: 0.1 },
  [M.cane]: { dark: '#684A24', light: '#94703C', gloss: 0.1 },
  [M.casing]: { dark: '#A79C88', light: '#CFC5B0', gloss: 0.1 },
  [M.shelves]: { dark: '#2A1A10', light: '#553722', gloss: 0 },
  [M.screen]: { dark: '#1F1814', light: '#AEBF5E', gloss: 0 },
  [M.amber]: { dark: '#FFB862', light: '#FFB862', gloss: 0 },
  [M.olive]: { dark: '#C6CC68', light: '#C6CC68', gloss: 0 },
};

/** Share of light each sends back, used only when the light is worked out. */
export const BOUNCE: Record<Material, number> = {
  [M.sandstone]: 0.38, [M.limestone]: 0.5, [M.floor]: 0.18, [M.walnut]: 0.04, [M.bronze]: 0.07, [M.jade]: 0.25,
  [M.tile]: 0.07, [M.cane]: 0.15, [M.casing]: 0.45, [M.shelves]: 0.35, [M.screen]: 0.02, [M.amber]: 0, [M.olive]: 0,
};

/** Timber and cane have a grain, which runs along the longest side of each piece. */
export const hasGrain = (material: Material) => material === M.walnut || material === M.cane || material === M.bronze;
