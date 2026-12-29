import React, { ComponentProps, forwardRef, lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';
import type { EditorCanvasHandle } from './EditorCanvas';

// On the web Skia runs on CanvasKit, a WebAssembly file served from the site
// root (copied into public/ by `setup-skia-web`). It has to be loaded before
// any Skia module is even imported, so the canvas is imported on demand and
// the rest of the app never pays for the download.
// Without this the browser throws the drawing away after showing it, and the
// saved photo comes out blank.
const getContext = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, type: string, options?: object) => any;
HTMLCanvasElement.prototype.getContext = function keepDrawing(this: HTMLCanvasElement, type: string, options?: object) {
  return getContext.call(this, type, type.startsWith('webgl') ? { ...options, preserveDrawingBuffer: true } : options);
} as typeof HTMLCanvasElement.prototype.getContext;

const LazyCanvas = lazy(async () => {
  await LoadSkiaWeb({ locateFile: (file: string) => `/${file}` });
  return import('./EditorCanvas');
});

export const EditorCanvas = forwardRef<EditorCanvasHandle, ComponentProps<typeof LazyCanvas>>(
  function EditorCanvasWeb(props, ref) {
    return (
      <Suspense fallback={<View style={{ width: props.width, height: props.height, justifyContent: 'center' }}><ActivityIndicator /></View>}>
        <LazyCanvas {...props} ref={ref} />
      </Suspense>
    );
  },
);
