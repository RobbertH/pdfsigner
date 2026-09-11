import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, highlighterColors, highlighterWidths, penColors, penWidths } from '@/theme';
import type { Tool } from './PdfPageView';
import { ToolButton } from './ToolButton';

type TopProps = {
  title: string;
  pageLabel: string;
  canUndo: boolean;
  canRedo: boolean;
  busy: boolean;
  onBack: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSign: () => void;
  onExport: () => void;
};

export function TopToolbar({ title, pageLabel, canUndo, canRedo, busy, onBack, onUndo, onRedo, onSign, onExport }: TopProps) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingTop: insets.top }]}>
      <View style={styles.row}>
        <ToolButton icon="chevron-back" onPress={onBack} accessibilityLabel="Back" />
        <View style={styles.titleBlock}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          <Text style={styles.subtitle}>{pageLabel}</Text>
        </View>
        <ToolButton icon="arrow-undo" onPress={onUndo} disabled={!canUndo} accessibilityLabel="Undo" />
        <ToolButton icon="arrow-redo" onPress={onRedo} disabled={!canRedo} accessibilityLabel="Redo" />
        <ToolButton icon="draw-pen" iconSet="material" onPress={onSign} accessibilityLabel="Add signature" />
        <ToolButton icon="share-outline" onPress={onExport} disabled={busy} accessibilityLabel="Export" />
      </View>
    </View>
  );
}

type BottomProps = {
  tool: Tool;
  onToolChange: (tool: Tool) => void;
  penColor: string;
  penWidth: number;
  highlighterColor: string;
  highlighterWidth: number;
  onPenColor: (color: string) => void;
  onPenWidth: (width: number) => void;
  onHighlighterColor: (color: string) => void;
  onHighlighterWidth: (width: number) => void;
};

export function BottomToolbar({
  tool,
  onToolChange,
  penColor,
  penWidth,
  highlighterColor,
  highlighterWidth,
  onPenColor,
  onPenWidth,
  onHighlighterColor,
  onHighlighterWidth,
}: BottomProps) {
  const insets = useSafeAreaInsets();
  const showOptions = tool === 'pen' || tool === 'highlighter';
  const swatches = tool === 'pen' ? penColors : highlighterColors;
  const widths = tool === 'pen' ? penWidths : highlighterWidths;
  const activeColor = tool === 'pen' ? penColor : highlighterColor;
  const activeWidth = tool === 'pen' ? penWidth : highlighterWidth;

  return (
    <View style={[styles.bar, { paddingBottom: insets.bottom }]}>
      {showOptions && (
        <View style={styles.optionsRow}>
          {swatches.map((color) => (
            <Pressable
              key={color}
              onPress={() => (tool === 'pen' ? onPenColor(color) : onHighlighterColor(color))}
              accessibilityRole="button"
              accessibilityLabel={`Colour ${color}`}
              style={[styles.swatch, { backgroundColor: color }, activeColor === color && styles.swatchActive]}
            />
          ))}
          <View style={styles.spacer} />
          {widths.map((width, index) => (
            <Pressable
              key={width}
              onPress={() => (tool === 'pen' ? onPenWidth(width) : onHighlighterWidth(width))}
              accessibilityRole="button"
              accessibilityLabel={`Stroke width ${width}`}
              style={[styles.widthButton, activeWidth === width && styles.widthButtonActive]}
            >
              <View
                style={{
                  width: 8 + index * 5,
                  height: 8 + index * 5,
                  borderRadius: 12,
                  backgroundColor: activeColor,
                }}
              />
            </Pressable>
          ))}
        </View>
      )}
      <View style={styles.row}>
        <ToolButton icon="hand-left-outline" label="Move" active={tool === 'hand'} onPress={() => onToolChange('hand')} />
        <ToolButton icon="pencil" label="Draw" active={tool === 'pen'} onPress={() => onToolChange('pen')} />
        <ToolButton
          icon="marker"
          iconSet="material"
          label="Highlight"
          active={tool === 'highlighter'}
          onPress={() => onToolChange('highlighter')}
        />
        <ToolButton
          icon="eraser"
          iconSet="material"
          label="Erase"
          active={tool === 'eraser'}
          onPress={() => onToolChange('eraser')}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: colors.toolbar,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 4,
    height: 56,
  },
  titleBlock: {
    flex: 1,
    paddingHorizontal: 4,
  },
  title: {
    color: colors.toolbarText,
    fontSize: 15,
    fontWeight: '600',
  },
  subtitle: {
    color: colors.toolbarMuted,
    fontSize: 12,
  },
  optionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#374151',
    gap: 10,
  },
  spacer: {
    flex: 1,
  },
  swatch: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatchActive: {
    borderColor: '#fff',
  },
  widthButton: {
    width: 34,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  widthButtonActive: {
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
});
