import type { RefObject } from 'react';
import html2canvas from 'html2canvas';

// react-native-view-shot's web version always paints a white background, which
// would turn a text or sticker layer into a white sheet over the video. So the
// web captures the element itself and keeps what is transparent transparent.
export async function captureView(
  _shot: RefObject<unknown>,
  content: RefObject<unknown>,
): Promise<string | undefined> {
  const node = content.current as HTMLElement | null;
  if (!node) return undefined;
  // Up to the server's 1080-wide frame, so text stays sharp in the result.
  const scale = Math.min(4, Math.max(window.devicePixelRatio, 1080 / Math.max(1, node.offsetWidth)));
  const canvas = await html2canvas(node, { backgroundColor: null, useCORS: true, logging: false, scale });
  return canvas.toDataURL('image/png');
}
