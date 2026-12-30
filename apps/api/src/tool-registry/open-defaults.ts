// Capabilities that work unless switched off, including on accounts set up
// before they existed (the access screen already shows those as on). Only for
// things that read nothing personal and publish nothing.
const OPEN_BY_DEFAULT = ['poster.design'];

export const withOpenDefaults = (saved: unknown): Record<string, boolean> => ({
  ...Object.fromEntries(OPEN_BY_DEFAULT.map((key) => [key, true])),
  ...((saved || {}) as Record<string, boolean>),
});
