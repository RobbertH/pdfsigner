import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, PixelRatio, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Svg, { Path } from 'react-native-svg';
import type { Annotation, InkTool, PageInfo, Point, Rect, SavedSignature } from '@/types';
import { strokeToSvgPath, thinPoints } from '@/geometry/strokes';
import { MAX_RENDER_WIDTH, type PdfRenderSession } from '@/pdf/renderer';
import { SignatureSticker } from './SignatureSticker';

export type Tool = 'hand' | 'pen' | 'highlighter' | 'eraser';

export type InkStyle = { color: string; width: number; opacity: number };

type Props = {
  pageIndex: number;
  page: PageInfo;
  displayWidth: number;
  session: PdfRenderSession;
  annotations: Annotation[];
  signatures: Record<string, SavedSignature>;
  tool: Tool;
  inkStyle: InkStyle;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onStroke: (pageIndex: number, tool: InkTool, style: InkStyle, points: Point[]) => void;
  onErase: (pageIndex: number, point: Point) => void;
  onSignatureChange: (id: string, rect: Rect, commit: boolean) => void;
  onSignatureDelete: (id: string) => void;
};

/** Rounds a pixel width up to a bucket so small zoom changes reuse a render. */
function bucketWidth(pixels: number): number {
  const bucket = 512;
  return Math.min(MAX_RENDER_WIDTH, Math.ceil(pixels / bucket) * bucket);
}

function PdfPageViewInner({
  pageIndex,
  page,
  displayWidth,
  session,
  annotations,
  signatures,
  tool,
  inkStyle,
  selectedId,
  onSelect,
  onStroke,
  onErase,
  onSignatureChange,
  onSignatureDelete,
}: Props) {
  const scale = displayWidth / page.width;
  const displayHeight = page.height * scale;
  const targetWidth = bucketWidth(displayWidth * PixelRatio.get());

  const [imageUri, setImageUri] = useState<string | null>(null);
  const [draft, setDraft] = useState<Point[] | null>(null);
  const draftRef = useRef<Point[]>([]);

  // Everything the gestures need, readable without recreating the handlers.
  const latest = useRef({ scale, tool, inkStyle, onStroke, onErase, onSelect, pageIndex });
  latest.current = { scale, tool, inkStyle, onStroke, onErase, onSelect, pageIndex };

  useEffect(() => {
    let cancelled = false;
    session
      .pageImage(pageIndex, targetWidth)
      .then((image) => {
        if (!cancelled) setImageUri(image.uri);
      })
      .catch((error) => console.warn(`Failed to render page ${pageIndex}`, error));
    return () => {
      cancelled = true;
    };
  }, [session, pageIndex, targetWidth]);

  const drawGesture = useMemo(() => {
    const toPagePoint = (x: number, y: number): Point => ({
      x: x / latest.current.scale,
      y: y / latest.current.scale,
    });

    return Gesture.Pan()
      .runOnJS(true)
      .minDistance(0)
      .maxPointers(1)
      .onBegin((event) => {
        const { tool: activeTool } = latest.current;
        latest.current.onSelect(null);
        const point = toPagePoint(event.x, event.y);
        if (activeTool === 'eraser') {
          latest.current.onErase(latest.current.pageIndex, point);
          return;
        }
        draftRef.current = [point];
        setDraft(draftRef.current);
      })
      .onUpdate((event) => {
        const point = toPagePoint(event.x, event.y);
        if (latest.current.tool === 'eraser') {
          latest.current.onErase(latest.current.pageIndex, point);
          return;
        }
        draftRef.current = [...draftRef.current, point];
        setDraft(draftRef.current);
      })
      .onFinalize((_event, success) => {
        const { tool: activeTool, inkStyle: style, onStroke: commit, pageIndex: index } = latest.current;
        const points = draftRef.current;
        draftRef.current = [];
        setDraft(null);
        if (activeTool === 'eraser' || points.length === 0) return;
        // A cancelled gesture (e.g. a second finger started a pinch) drops the stroke.
        if (!success) return;
        commit(index, activeTool === 'highlighter' ? 'highlighter' : 'pen', style, thinPoints(points));
      });
  }, []);

  const tapGesture = useMemo(
    () =>
      Gesture.Tap()
        .runOnJS(true)
        .onEnd(() => latest.current.onSelect(null)),
    [],
  );

  const project = (p: Point): Point => ({ x: p.x * scale, y: p.y * scale });

  const inkAnnotations = annotations.filter((a) => a.type === 'ink');
  const signatureAnnotations = annotations.filter((a) => a.type === 'signature');

  return (
    <View style={[styles.page, { width: displayWidth, height: displayHeight }]}>
      {imageUri ? (
        <Image
          source={{ uri: imageUri }}
          style={StyleSheet.absoluteFill}
          contentFit="fill"
          cachePolicy="none"
          transition={0}
        />
      ) : (
        <View style={styles.loading}>
          <ActivityIndicator />
        </View>
      )}

      <Svg style={StyleSheet.absoluteFill} pointerEvents="none" width={displayWidth} height={displayHeight}>
        {inkAnnotations.map((annotation) => (
          <Path
            key={annotation.id}
            d={strokeToSvgPath(annotation.points, project)}
            stroke={annotation.color}
            strokeWidth={annotation.width * scale}
            strokeOpacity={annotation.opacity}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        ))}
        {draft && draft.length > 0 && tool !== 'eraser' && (
          <Path
            d={strokeToSvgPath(draft, project)}
            stroke={inkStyle.color}
            strokeWidth={inkStyle.width * scale}
            strokeOpacity={inkStyle.opacity}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        )}
      </Svg>

      {tool === 'hand' ? (
        <GestureDetector gesture={tapGesture}>
          <View style={StyleSheet.absoluteFill} />
        </GestureDetector>
      ) : (
        <GestureDetector gesture={drawGesture}>
          <View style={StyleSheet.absoluteFill} />
        </GestureDetector>
      )}

      {signatureAnnotations.map((annotation) => {
        const signature = signatures[annotation.signatureId];
        if (!signature) return null;
        return (
          <SignatureSticker
            key={annotation.id}
            annotation={annotation}
            signature={signature}
            scale={scale}
            pageWidth={page.width}
            pageHeight={page.height}
            selected={selectedId === annotation.id}
            onSelect={onSelect}
            onChange={onSignatureChange}
            onDelete={onSignatureDelete}
          />
        );
      })}
    </View>
  );
}

export const PdfPageView = React.memo(PdfPageViewInner);

const styles = StyleSheet.create({
  page: {
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  loading: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
