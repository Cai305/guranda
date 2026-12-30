// A template drawn small, laid out the same way the editor lays it out.
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { PosterTemplate } from './posterTemplates';
import { fontLetterSpacing, resolveFontFamily, useEditorFonts } from './fonts';
import { CANVAS_WIDTH } from './posterDraft';

interface Props {
  template: PosterTemplate;
  lines: string[];
  width: number;
  ratio: number;
}

export default function PosterPreview({ template, lines, width, ratio }: Props) {
  useEditorFonts();
  const height = width / ratio;
  const scale = width / CANVAS_WIDTH;
  // A box twice the poster's size, centred on the point, so its child sits centred there.
  const centred = (x: number, y: number) =>
    ({ position: 'absolute', left: x * width - width, top: y * height - height, width: width * 2, height: height * 2, alignItems: 'center', justifyContent: 'center' }) as const;

  return (
    <View style={{ width, height, overflow: 'hidden' }}>
      <LinearGradient colors={template.gradient} style={StyleSheet.absoluteFill} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} />
      {(template.shapes ?? []).map((sh, i) => {
        const w = sh.widthPct * width;
        const h = Math.max(1, sh.heightPct * height);
        return (
          <View key={`s${i}`} style={centred(sh.xPct, sh.yPct)}>
            <View
              style={{
                width: w,
                height: h,
                backgroundColor: sh.color,
                borderRadius: sh.shapeType === 'circle' ? Math.max(w, h) / 2 : (sh.cornerRadius ?? 0) * scale,
              }}
            />
          </View>
        );
      })}
      {template.texts.map((tx, i) => (
        <View key={`t${i}`} style={centred(tx.xPct, tx.yPct)}>
          <Text
            style={{
              maxWidth: width * 0.94,
              color: tx.color,
              textAlign: tx.align,
              fontFamily: resolveFontFamily(tx.fontFamily, tx.bold),
              fontSize: Math.max(6, tx.fontSize * scale),
              letterSpacing: (fontLetterSpacing(tx.fontFamily) ?? 0) * scale,
              ...(tx.backgroundColor ? { backgroundColor: tx.backgroundColor, paddingHorizontal: 10 * scale, borderRadius: 8 * scale } : null),
            }}
          >
            {lines[i] ?? tx.text}
          </Text>
        </View>
      ))}
    </View>
  );
}
