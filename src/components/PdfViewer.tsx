import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, StyleSheet, View } from 'react-native';
import { FlatList, Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import type { Annotation, InkTool, PageInfo, Point, Rect, SavedSignature } from '@/types';
import type { PdfRenderSession } from '@/pdf/renderer';
import { MAX_ZOOM, MIN_ZOOM, PAGE_GAP, colors } from '@/theme';
import { PdfPageView, type InkStyle, type Tool } from './PdfPageView';

type Props = {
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
  onVisiblePageChange: (pageIndex: number) => void;
};

export type PdfViewerHandle = {
  scrollToPage: (pageIndex: number) => void;
  currentPage: () => number;
};

const clampZoom = (z: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));

/**
 * Continuous vertical page list with pinch-to-zoom. Zoom is applied as a live
 * transform while pinching and committed to the layout when the gesture ends,
 * keeping the point under the fingers in place.
 */
export const PdfViewer = React.forwardRef<PdfViewerHandle, Props>(function PdfViewer(
  {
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
    onVisiblePageChange,
  },
  ref,
) {
  const [container, setContainer] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const horizontalRef = useRef<ScrollView>(null);
  const listRef = useRef<FlatList<PageInfo>>(null);
  const offset = useRef({ x: 0, y: 0 });
  const pendingOffset = useRef<{ x: number; y: number } | null>(null);
  const currentPage = useRef(0);

  const pinchScale = useSharedValue(1);
  const focal = useSharedValue({ x: 0, y: 0 });

  const baseWidth = Math.max(0, container.width - PAGE_GAP * 2);
  const displayWidth = baseWidth * zoom;
  const contentWidth = Math.max(container.width, displayWidth + PAGE_GAP * 2);

  const layouts = useMemo(() => {
    let y = PAGE_GAP;
    return session.pages.map((page) => {
      const height = (page.height / page.width) * displayWidth;
      const item = { offset: y, length: height + PAGE_GAP };
      y += height + PAGE_GAP;
      return item;
    });
  }, [session.pages, displayWidth]);

  const commitZoom = useCallback(
    (scale: number, focalX: number, focalY: number) => {
      const next = clampZoom(zoom * scale);
      if (next === zoom) {
        pinchScale.value = 1;
        return;
      }
      const factor = next / zoom;
      pendingOffset.current = {
        x: Math.max(0, (offset.current.x + focalX) * factor - focalX),
        y: Math.max(0, (offset.current.y + focalY) * factor - focalY),
      };
      setZoom(next);
    },
    [zoom, pinchScale],
  );

  // Once the new zoom has laid out, jump the scroll views so the content under
  // the fingers stays put, then drop the temporary transform.
  useEffect(() => {
    const pending = pendingOffset.current;
    if (!pending) return;
    pendingOffset.current = null;
    horizontalRef.current?.scrollTo({ x: pending.x, animated: false });
    listRef.current?.scrollToOffset({ offset: pending.y, animated: false });
    offset.current = pending;
    pinchScale.value = 1;
  }, [zoom, pinchScale]);

  const pinch = useMemo(
    () =>
      Gesture.Pinch()
        .onStart((event) => {
          focal.value = { x: event.focalX, y: event.focalY };
        })
        .onUpdate((event) => {
          pinchScale.value = event.scale;
        })
        .onEnd(() => {
          runOnJS(commitZoom)(pinchScale.value, focal.value.x, focal.value.y);
        }),
    [commitZoom, pinchScale, focal],
  );

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: focal.value.x },
      { translateY: focal.value.y },
      { scale: pinchScale.value },
      { translateX: -focal.value.x },
      { translateY: -focal.value.y },
    ],
  }));

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setContainer({ width, height });
  }, []);

  const onVerticalScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = event.nativeEvent.contentOffset.y;
      offset.current.y = y;
      // The "current" page is the one covering the vertical middle of the viewport.
      const middle = y + container.height / 2;
      let index = layouts.findIndex((l) => middle >= l.offset && middle < l.offset + l.length);
      if (index === -1) index = middle < PAGE_GAP ? 0 : layouts.length - 1;
      if (index !== currentPage.current) {
        currentPage.current = index;
        onVisiblePageChange(index);
      }
    },
    [container.height, layouts, onVisiblePageChange],
  );

  const onHorizontalScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current.x = event.nativeEvent.contentOffset.x;
  }, []);

  React.useImperativeHandle(
    ref,
    () => ({
      scrollToPage: (pageIndex: number) => {
        const layout = layouts[pageIndex];
        if (layout) listRef.current?.scrollToOffset({ offset: layout.offset - PAGE_GAP, animated: true });
      },
      currentPage: () => currentPage.current,
    }),
    [layouts],
  );

  const scrollEnabled = tool === 'hand' && selectedId === null;

  const renderItem = useCallback(
    ({ item, index }: { item: PageInfo; index: number }) => (
      <View style={styles.pageRow}>
        <PdfPageView
          pageIndex={index}
          page={item}
          displayWidth={displayWidth}
          session={session}
          annotations={annotations.filter((a) => a.page === index)}
          signatures={signatures}
          tool={tool}
          inkStyle={inkStyle}
          selectedId={selectedId}
          onSelect={onSelect}
          onStroke={onStroke}
          onErase={onErase}
          onSignatureChange={onSignatureChange}
          onSignatureDelete={onSignatureDelete}
        />
      </View>
    ),
    [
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
    ],
  );

  return (
    <View style={styles.container} onLayout={onLayout}>
      {container.width > 0 && (
        <GestureDetector gesture={pinch}>
          <Animated.View style={[styles.container, animatedStyle]}>
            <ScrollView
              ref={horizontalRef}
              horizontal
              bounces={false}
              scrollEnabled={scrollEnabled && contentWidth > container.width}
              showsHorizontalScrollIndicator={false}
              onScroll={onHorizontalScroll}
              scrollEventThrottle={16}
              contentContainerStyle={{ width: contentWidth }}
            >
              <FlatList
                ref={listRef}
                data={session.pages}
                keyExtractor={(_item, index) => String(index)}
                renderItem={renderItem}
                getItemLayout={(_data, index) => ({ index, ...layouts[index] })}
                style={{ width: contentWidth, height: container.height }}
                contentContainerStyle={{ paddingTop: PAGE_GAP, paddingBottom: PAGE_GAP, alignItems: 'center' }}
                scrollEnabled={scrollEnabled}
                onScroll={onVerticalScroll}
                scrollEventThrottle={32}
                windowSize={5}
                initialNumToRender={2}
                maxToRenderPerBatch={2}
                removeClippedSubviews={false}
                extraData={[annotations, selectedId, tool, inkStyle, displayWidth]}
              />
            </ScrollView>
          </Animated.View>
        </GestureDetector>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    overflow: 'hidden',
  },
  pageRow: {
    marginBottom: PAGE_GAP,
  },
});
