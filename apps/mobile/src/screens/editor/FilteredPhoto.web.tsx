import React, { useId } from 'react';
import { ColorMatrix as Matrix } from './filters';

// The browser filters an image itself, with the same numbers the phones use.
export default function FilteredPhoto({
  sourceUrl, filterMatrix,
}: { sourceUrl: string; width: number; height: number; filterMatrix: Matrix }) {
  const id = `photo-filter-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <>
      <svg width="0" height="0" style={{ position: 'absolute' }}>
        <filter id={id} colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values={filterMatrix.join(' ')} />
        </filter>
      </svg>
      <img
        src={sourceUrl}
        alt=""
        style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: 'cover', filter: `url(#${id})` }}
      />
    </>
  );
}
