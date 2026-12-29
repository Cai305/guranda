import React, { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { Canvas, ColorMatrix, Group, Image as SkiaImage, useVideo } from '@shopify/react-native-skia';
import { useSharedValue } from 'react-native-reanimated';
import { ColorMatrix as Matrix } from './filters';

// One paused frame of the clip with the chosen filter applied to its real
// pixels. Laid over the video player while it is stopped.
export default function FilteredFrame({
  sourceUrl, timeMs, width, height, filterMatrix,
}: { sourceUrl: string; timeMs: number; width: number; height: number; filterMatrix: Matrix }) {
  // Skia's video `seek` is in milliseconds.
  const seek = useSharedValue<number | null>(timeMs);
  const { currentFrame, rotation } = useVideo(sourceUrl, { paused: true, seek, looping: false, volume: 0 });

  useEffect(() => { seek.value = timeMs; }, [timeMs, seek]);

  // Phones often store portrait video sideways with a rotation flag.
  const sideways = rotation === 90 || rotation === 270;
  const w = sideways ? height : width;
  const h = sideways ? width : height;

  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <Group origin={{ x: width / 2, y: height / 2 }} transform={[{ rotate: (rotation * Math.PI) / 180 }]}>
        <SkiaImage image={currentFrame} x={(width - w) / 2} y={(height - h) / 2} width={w} height={h} fit="cover">
          <ColorMatrix matrix={filterMatrix} />
        </SkiaImage>
      </Group>
    </Canvas>
  );
}
