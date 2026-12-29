import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { SavedSignature } from '@/types';
import { strokeToSvgPath } from '@/geometry/strokes';
import { oversized } from '@/geometry/viewport';

type Props = {
  signature: SavedSignature;
  width: number;
  height: number;
  color?: string;
  /**
   * Rasterise at this multiple of the box size (the box itself stays
   * `width` x `height`). Used on the zoomed document so a signature is as
   * sharp as the page around it.
   */
  resolution?: number;
};

/**
 * Draws a saved signature scaled uniformly into a box. Stroke widths scale
 * with the viewBox, exactly like they will in the exported PDF.
 */
export const SignatureGlyph = React.memo(function SignatureGlyph({
  signature,
  width,
  height,
  color,
  resolution,
}: Props) {
  const viewBox = `0 0 ${Math.max(signature.width, 1)} ${Math.max(signature.height, 1)}`;
  const paths = signature.strokes.map((stroke, index) => (
    <Path
      key={index}
      d={strokeToSvgPath(stroke.points)}
      stroke={color ?? signature.color}
      strokeWidth={stroke.width}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ));

  if (resolution === undefined) {
    return (
      <Svg width={width} height={height} viewBox={viewBox} preserveAspectRatio="xMidYMid meet" pointerEvents="none">
        {paths}
      </Svg>
    );
  }

  const box = oversized(width, height, resolution);
  return (
    <View style={{ width, height }} pointerEvents="none">
      <Svg
        width={box.width}
        height={box.height}
        viewBox={viewBox}
        preserveAspectRatio="xMidYMid meet"
        pointerEvents="none"
        style={[styles.oversized, box]}
      >
        {paths}
      </Svg>
    </View>
  );
});

const styles = StyleSheet.create({
  oversized: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
});
