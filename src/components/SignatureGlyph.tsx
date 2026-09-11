import React from 'react';
import Svg, { Path } from 'react-native-svg';
import type { SavedSignature } from '@/types';
import { strokeToSvgPath } from '@/geometry/strokes';

type Props = {
  signature: SavedSignature;
  width: number;
  height: number;
  color?: string;
};

/**
 * Draws a saved signature scaled uniformly into a box. Stroke widths scale
 * with the viewBox, exactly like they will in the exported PDF.
 */
export const SignatureGlyph = React.memo(function SignatureGlyph({ signature, width, height, color }: Props) {
  return (
    <Svg
      width={width}
      height={height}
      viewBox={`0 0 ${Math.max(signature.width, 1)} ${Math.max(signature.height, 1)}`}
      preserveAspectRatio="xMidYMid meet"
      pointerEvents="none"
    >
      {signature.strokes.map((stroke, index) => (
        <Path
          key={index}
          d={strokeToSvgPath(stroke.points)}
          stroke={color ?? signature.color}
          strokeWidth={stroke.width}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      ))}
    </Svg>
  );
});
