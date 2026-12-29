import type { RefObject } from 'react';

/** A picture of the editor's canvas, as a file URI (phones) or data URI (web). */
export async function captureView(
  shot: RefObject<{ capture?: () => Promise<string> } | null>,
  _content: RefObject<unknown>,
): Promise<string | undefined> {
  return shot.current?.capture?.();
}
