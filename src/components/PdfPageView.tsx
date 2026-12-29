import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, PixelRatio, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Path } from 'react-native-svg';
import type { InkAnnotation, PageInfo } from '@/types';
import { inkBounds } from '@/geometry/ink';
import { strokeToSvgPath } from '@/geometry/strokes';
import { overlayFactor, oversized } from '@/geometry/viewport';
import type { PageImage, PageImageSource } from '@/pdf/pageImages';
import { RenderCancelled } from '@/pdf/renderQueue';

type Props = {
  pageIndex: number;
  page: PageInfo;
  /** Position and size on the canvas, in content units (dp at zoom 1). */
  left: number;
  top: number;
  width: number;
  height: number;
  source: PageImageSource;
  /** Bitmap width that is sharp at zoom 1. Loaded first. */
  baseWidth: number;
  /** Bitmap width that is sharp at the zoom the viewer came to rest at. */
  targetWidth: number;
  /** Pages on screen render before pages kept ready off screen. */
  priority: number;
  ink: readonly InkAnnotation[];
  /** Zoom the ink overlay should be sharp at. */
  inkDetail: number;
};

/** Upper bound for the bitmap behind a page's ink overlay (32 MB). */
const INK_MAX_PIXELS = 8_000_000;

/**
 * Loads the page bitmap and swaps in sharper (or smaller) ones without ever
 * showing a blank page: a new bitmap is stacked on top of the current one and
 * the old one is removed only after the new one is on screen.
 */
function usePageBitmaps(
  source: PageImageSource,
  pageIndex: number,
  baseWidth: number,
  targetWidth: number,
  priority: number,
) {
  const [shown, setShown] = useState<PageImage | null>(null);
  const [incoming, setIncoming] = useState<PageImage | null>(null);
  const shownUri = useRef<string | null>(null);
  shownUri.current = shown?.uri ?? null;

  // The first bitmap is the cheap one, so a page is never blank for long.
  const wanted = shown ? targetWidth : baseWidth;

  useEffect(() => {
    let active = true;
    const request = source.requestPageImage(pageIndex, wanted, priority);
    request.promise.then(
      (image) => {
        if (!active) return;
        setIncoming((current) => {
          if (image.uri === shownUri.current) return null;
          return current?.uri === image.uri ? current : image;
        });
      },
      (error) => {
        if (active && !(error instanceof RenderCancelled)) console.warn(`Failed to render page ${pageIndex}`, error);
      },
    );
    return () => {
      active = false;
      request.cancel();
    };
  }, [source, pageIndex, wanted, priority]);

  const promote = useCallback((image: PageImage) => {
    setShown(image);
    setIncoming((current) => (current?.uri === image.uri ? null : current));
  }, []);

  const discard = useCallback((image: PageImage) => {
    setIncoming((current) => (current?.uri === image.uri ? null : current));
  }, []);

  const layers = useMemo(() => {
    const result: PageImage[] = [];
    if (shown) result.push(shown);
    if (incoming && incoming.uri !== shown?.uri) result.push(incoming);
    return result;
  }, [shown, incoming]);

  return { shown, layers, promote, discard };
}

const InkPath = React.memo(function InkPath({ stroke }: { stroke: InkAnnotation }) {
  const d = useMemo(() => strokeToSvgPath(stroke.points), [stroke.points]);
  return (
    <Path
      d={d}
      stroke={stroke.color}
      strokeWidth={stroke.width}
      strokeOpacity={stroke.opacity}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  );
});

type InkLayerProps = {
  strokes: readonly InkAnnotation[];
  page: PageInfo;
  /** Page width on the canvas. */
  width: number;
  detail: number;
};

/**
 * The strokes of one page, drawn in page points. Only the box the ink covers
 * is rasterised, at up to `detail` times its size, so ink stays as sharp as
 * the page under it when zoomed in.
 */
const InkLayer = React.memo(function InkLayer({ strokes, page, width, detail }: InkLayerProps) {
  const bounds = useMemo(() => inkBounds(strokes, page.width, page.height), [strokes, page.width, page.height]);
  if (!bounds || !(page.width > 0)) return null;

  const scale = width / page.width;
  const boxWidth = bounds.width * scale;
  const boxHeight = bounds.height * scale;
  const factor = overlayFactor(detail, boxWidth, boxHeight, PixelRatio.get(), INK_MAX_PIXELS);
  const box = oversized(boxWidth, boxHeight, factor);

  return (
    <Svg
      pointerEvents="none"
      width={box.width}
      height={box.height}
      viewBox={`${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`}
      style={[styles.overlay, { left: bounds.x * scale, top: bounds.y * scale }, box]}
    >
      {strokes.map((stroke) => (
        <InkPath key={stroke.id} stroke={stroke} />
      ))}
    </Svg>
  );
});

/**
 * One page on the canvas: its bitmap and the ink drawn on it. It takes no
 * touches; gestures live on the layers above (see PdfViewer).
 */
export const PdfPageView = React.memo(function PdfPageView({
  pageIndex,
  page,
  left,
  top,
  width,
  height,
  source,
  baseWidth,
  targetWidth,
  priority,
  ink,
  inkDetail,
}: Props) {
  const { shown, layers, promote, discard } = usePageBitmaps(source, pageIndex, baseWidth, targetWidth, priority);

  return (
    <View style={[styles.page, { left, top, width, height }]}>
      {!shown && (
        <View style={styles.loading}>
          <ActivityIndicator />
        </View>
      )}
      {layers.map((layer) => {
        const pending = layer !== shown;
        return (
          <Image
            key={layer.uri}
            source={{ uri: layer.uri }}
            style={styles.bitmap}
            contentFit="fill"
            cachePolicy="none"
            transition={0}
            // The bitmap is deliberately larger than the view when zoomed in.
            allowDownscaling={false}
            onDisplay={pending ? () => promote(layer) : undefined}
            onError={pending ? () => discard(layer) : undefined}
          />
        );
      })}
      {ink.length > 0 && <InkLayer strokes={ink} page={page} width={width} detail={inkDetail} />}
    </View>
  );
});

const fill = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const;

const styles = StyleSheet.create({
  page: {
    position: 'absolute',
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  bitmap: fill,
  loading: {
    ...fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlay: {
    position: 'absolute',
  },
});
