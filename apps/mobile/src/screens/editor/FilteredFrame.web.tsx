import React, { useEffect, useId, useRef } from 'react';
import { ColorMatrix as Matrix } from './filters';

// The browser can filter a video element itself: an SVG colour matrix takes
// the same numbers as the Skia one the phones use, with no engine to download.
export default function FilteredFrame({
  sourceUrl, timeMs, filterMatrix,
}: { sourceUrl: string; timeMs: number; width: number; height: number; filterMatrix: Matrix }) {
  const video = useRef<HTMLVideoElement>(null);
  const id = `frame-filter-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

  useEffect(() => {
    if (video.current) video.current.currentTime = timeMs / 1000;
  }, [timeMs]);

  return (
    <>
      <svg width="0" height="0" style={{ position: 'absolute' }}>
        <filter id={id} colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values={filterMatrix.join(' ')} />
        </filter>
      </svg>
      <video
        ref={video}
        src={sourceUrl}
        muted
        playsInline
        preload="auto"
        onLoadedMetadata={(e) => { e.currentTarget.currentTime = timeMs / 1000; }}
        style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: 'cover', filter: `url(#${id})` }}
      />
    </>
  );
}
