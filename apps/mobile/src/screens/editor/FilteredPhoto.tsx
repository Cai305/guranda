import React from 'react';
import { StyleSheet } from 'react-native';
import { Canvas, ColorMatrix, Image as SkiaImage, useImage } from '@shopify/react-native-skia';
import { ColorMatrix as Matrix } from './filters';

// A photo clip with the chosen filter applied to its pixels.
export default function FilteredPhoto({
  sourceUrl, width, height, filterMatrix,
}: { sourceUrl: string; width: number; height: number; filterMatrix: Matrix }) {
  const image = useImage(sourceUrl);
  if (!image) return null;
  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <SkiaImage image={image} x={0} y={0} width={width} height={height} fit="cover">
        <ColorMatrix matrix={filterMatrix} />
      </SkiaImage>
    </Canvas>
  );
}
