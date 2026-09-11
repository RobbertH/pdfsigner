import React, { useImperativeHandle, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Svg, { Line, Path } from 'react-native-svg';
import type { Point, SignatureStroke } from '@/types';
import { strokeToSvgPath, thinPoints } from '@/geometry/strokes';
import { colors } from '@/theme';

type Props = {
  color: string;
  strokeWidth: number;
  onChange?: (strokes: SignatureStroke[]) => void;
};

export type SignaturePadHandle = {
  clear: () => void;
  undo: () => void;
  getStrokes: () => SignatureStroke[];
  getSize: () => { width: number; height: number };
};

/** A free-hand drawing surface for capturing a signature. */
export const SignaturePad = React.forwardRef<SignaturePadHandle, Props>(function SignaturePad(
  { color, strokeWidth, onChange },
  ref,
) {
  const [strokes, setStrokes] = useState<SignatureStroke[]>([]);
  const [draft, setDraft] = useState<Point[] | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const draftRef = useRef<Point[]>([]);
  const strokesRef = useRef<SignatureStroke[]>([]);
  const latest = useRef({ color, strokeWidth, onChange });
  latest.current = { color, strokeWidth, onChange };

  const commitStrokes = (next: SignatureStroke[]) => {
    strokesRef.current = next;
    setStrokes(next);
    latest.current.onChange?.(next);
  };

  useImperativeHandle(ref, () => ({
    clear: () => commitStrokes([]),
    undo: () => commitStrokes(strokesRef.current.slice(0, -1)),
    getStrokes: () => strokesRef.current,
    getSize: () => size,
  }));

  const gesture = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .minDistance(0)
        .maxPointers(1)
        .onBegin((event) => {
          draftRef.current = [{ x: event.x, y: event.y }];
          setDraft(draftRef.current);
        })
        .onUpdate((event) => {
          draftRef.current = [...draftRef.current, { x: event.x, y: event.y }];
          setDraft(draftRef.current);
        })
        .onFinalize(() => {
          const points = thinPoints(draftRef.current, 1);
          draftRef.current = [];
          setDraft(null);
          if (points.length === 0) return;
          commitStrokes([...strokesRef.current, { points, width: latest.current.strokeWidth }]);
        }),
    [],
  );

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize({ width, height });
  };

  return (
    <GestureDetector gesture={gesture}>
      <View style={styles.pad} onLayout={onLayout}>
        <Svg width={size.width} height={size.height} pointerEvents="none">
          {size.height > 0 && (
            <Line
              x1={24}
              x2={size.width - 24}
              y1={size.height * 0.72}
              y2={size.height * 0.72}
              stroke={colors.border}
              strokeWidth={1}
              strokeDasharray="6 6"
            />
          )}
          {strokes.map((stroke, index) => (
            <Path
              key={index}
              d={strokeToSvgPath(stroke.points)}
              stroke={color}
              strokeWidth={stroke.width}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          ))}
          {draft && (
            <Path
              d={strokeToSvgPath(draft)}
              stroke={color}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          )}
        </Svg>
      </View>
    </GestureDetector>
  );
});

const styles = StyleSheet.create({
  pad: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 16,
    overflow: 'hidden',
  },
});
