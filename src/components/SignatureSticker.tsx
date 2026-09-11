import React, { useMemo, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Ionicons } from '@expo/vector-icons';
import type { Rect, SavedSignature, SignatureAnnotation } from '@/types';
import { colors } from '@/theme';
import { SignatureGlyph } from './SignatureGlyph';

type Props = {
  annotation: SignatureAnnotation;
  signature: SavedSignature;
  /** Display pixels per page point. */
  scale: number;
  pageWidth: number;
  pageHeight: number;
  selected: boolean;
  onSelect: (id: string) => void;
  onChange: (id: string, rect: Rect, commit: boolean) => void;
  onDelete: (id: string) => void;
};

const MIN_WIDTH_PT = 24;
const HANDLE_SIZE = 28;

export function clampRect(rect: Rect, pageWidth: number, pageHeight: number): Rect {
  const width = Math.min(rect.width, pageWidth);
  const height = rect.height * (width / Math.max(rect.width, 0.0001));
  return {
    x: Math.max(0, Math.min(pageWidth - width, rect.x)),
    y: Math.max(0, Math.min(pageHeight - height, rect.y)),
    width,
    height,
  };
}

/**
 * A placed signature the user can tap to select, then drag, pinch or use the
 * corner handle to resize. Aspect ratio is always preserved.
 */
export function SignatureSticker(props: Props) {
  const { annotation, signature, scale, selected } = props;
  const { rect } = annotation;

  // Gestures are created once per selection state and read everything else
  // through this ref, so a re-render mid-drag never recreates the handlers.
  const latest = useRef(props);
  latest.current = props;
  const startRect = useRef<Rect>(rect);
  const currentRect = useRef<Rect>(rect);

  const gesture = useMemo(() => {
    const begin = () => {
      startRect.current = latest.current.annotation.rect;
      currentRect.current = startRect.current;
    };
    const move = (next: Rect) => {
      const { pageWidth, pageHeight, onChange, annotation: current } = latest.current;
      currentRect.current = clampRect(next, pageWidth, pageHeight);
      onChange(current.id, currentRect.current, false);
    };
    const finish = () => {
      const { onChange, annotation: current } = latest.current;
      onChange(current.id, currentRect.current, true);
    };
    const aspectOf = () => {
      const s = latest.current.signature;
      return s.height / Math.max(s.width, 1);
    };

    const tap = Gesture.Tap()
      .runOnJS(true)
      .onEnd(() => latest.current.onSelect(latest.current.annotation.id));

    const pan = Gesture.Pan()
      .runOnJS(true)
      .enabled(selected)
      .minDistance(2)
      .maxPointers(1)
      .onStart(begin)
      .onUpdate((event) => {
        const base = startRect.current;
        const s = latest.current.scale;
        move({ ...base, x: base.x + event.translationX / s, y: base.y + event.translationY / s });
      })
      .onEnd(finish);

    const pinch = Gesture.Pinch()
      .runOnJS(true)
      .enabled(selected)
      .onStart(begin)
      .onUpdate((event) => {
        const base = startRect.current;
        const width = Math.max(MIN_WIDTH_PT, base.width * event.scale);
        const height = width * aspectOf();
        move({
          x: base.x + base.width / 2 - width / 2,
          y: base.y + base.height / 2 - height / 2,
          width,
          height,
        });
      })
      .onEnd(finish);

    const handle = Gesture.Pan()
      .runOnJS(true)
      .minDistance(1)
      .onStart(begin)
      .onUpdate((event) => {
        const base = startRect.current;
        const width = Math.max(MIN_WIDTH_PT, base.width + event.translationX / latest.current.scale);
        move({ ...base, width, height: width * aspectOf() });
      })
      .onEnd(finish);

    return { body: Gesture.Race(tap, Gesture.Simultaneous(pan, pinch)), handle };
  }, [selected]);

  const left = rect.x * scale;
  const top = rect.y * scale;
  const width = rect.width * scale;
  const height = rect.height * scale;

  return (
    <View style={[styles.container, { left, top, width, height }]} pointerEvents="box-none">
      <GestureDetector gesture={gesture.body}>
        <View style={[styles.body, selected && styles.bodySelected]}>
          <SignatureGlyph signature={signature} width={width} height={height} />
        </View>
      </GestureDetector>
      {selected && (
        <>
          <Pressable
            onPress={() => props.onDelete(annotation.id)}
            hitSlop={8}
            style={styles.deleteButton}
            accessibilityLabel="Remove signature"
          >
            <Ionicons name="close" size={16} color="#fff" />
          </Pressable>
          <GestureDetector gesture={gesture.handle}>
            <View style={styles.resizeHandle} accessibilityLabel="Resize signature">
              <Ionicons name="resize" size={14} color="#fff" />
            </View>
          </GestureDetector>
        </>
      )}
    </View>
  );
}

const shadow = {
  shadowColor: '#000',
  shadowOpacity: 0.2,
  shadowRadius: 2,
  shadowOffset: { width: 0, height: 1 },
  elevation: 3,
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
  },
  body: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: 'transparent',
    borderRadius: 4,
  },
  bodySelected: {
    borderColor: colors.selection,
    borderStyle: 'dashed',
    backgroundColor: 'rgba(37, 99, 235, 0.06)',
  },
  deleteButton: {
    position: 'absolute',
    top: -HANDLE_SIZE / 2,
    right: -HANDLE_SIZE / 2,
    width: HANDLE_SIZE,
    height: HANDLE_SIZE,
    borderRadius: HANDLE_SIZE / 2,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
  },
  resizeHandle: {
    position: 'absolute',
    bottom: -HANDLE_SIZE / 2,
    right: -HANDLE_SIZE / 2,
    width: HANDLE_SIZE,
    height: HANDLE_SIZE,
    borderRadius: HANDLE_SIZE / 2,
    backgroundColor: colors.selection,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
  },
});
