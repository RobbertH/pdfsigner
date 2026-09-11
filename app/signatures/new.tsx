import React, { useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { SignatureStroke } from '@/types';
import { boundingBox } from '@/geometry/strokes';
import { useSignatures } from '@/hooks/useSignatures';
import { SignaturePad, type SignaturePadHandle } from '@/components/SignaturePad';
import { colors } from '@/theme';

const inkColors = ['#111827', '#1d4ed8'];
const widths = [2, 3.5, 5.5];

export default function NewSignatureScreen() {
  const router = useRouter();
  const { add, signatures } = useSignatures();
  const padRef = useRef<SignaturePadHandle>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState(inkColors[0]);
  const [strokeWidth, setStrokeWidth] = useState(widths[1]);
  const [hasInk, setHasInk] = useState(false);

  const save = () => {
    const strokes = padRef.current?.getStrokes() ?? [];
    if (strokes.length === 0) {
      Alert.alert('Nothing drawn', 'Draw your signature first.');
      return;
    }
    // Normalise: move the drawing to the origin with a little padding so the
    // saved signature is independent of the pad size.
    const maxWidth = Math.max(...strokes.map((s) => s.width));
    const box = boundingBox(
      strokes.flatMap((s) => s.points),
      maxWidth,
    );
    const normalised: SignatureStroke[] = strokes.map((s) => ({
      width: s.width,
      points: s.points.map((p) => ({ x: p.x - box.x, y: p.y - box.y })),
    }));
    add({
      name: name.trim() || `Signature ${signatures.length + 1}`,
      color,
      width: box.width,
      height: box.height,
      strokes: normalised,
    });
    router.back();
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Text style={styles.hint}>Sign above the line as you would on paper. Turning the phone sideways gives you more room.</Text>

      <View style={styles.padWrapper}>
        <SignaturePad ref={padRef} color={color} strokeWidth={strokeWidth} onChange={(s) => setHasInk(s.length > 0)} />
      </View>

      <View style={styles.optionsRow}>
        {inkColors.map((c) => (
          <Pressable
            key={c}
            onPress={() => setColor(c)}
            accessibilityLabel={`Ink colour ${c}`}
            style={[styles.swatch, { backgroundColor: c }, color === c && styles.swatchActive]}
          />
        ))}
        <View style={styles.spacer} />
        {widths.map((w, index) => (
          <Pressable
            key={w}
            onPress={() => setStrokeWidth(w)}
            accessibilityLabel={`Pen width ${w}`}
            style={[styles.widthButton, strokeWidth === w && styles.widthButtonActive]}
          >
            <View style={{ width: 8 + index * 5, height: 8 + index * 5, borderRadius: 12, backgroundColor: color }} />
          </Pressable>
        ))}
        <View style={styles.spacer} />
        <Pressable onPress={() => padRef.current?.undo()} disabled={!hasInk} hitSlop={8} accessibilityLabel="Undo stroke">
          <Ionicons name="arrow-undo" size={22} color={hasInk ? colors.text : colors.textMuted} />
        </Pressable>
        <Pressable onPress={() => padRef.current?.clear()} disabled={!hasInk} hitSlop={8} accessibilityLabel="Clear">
          <Ionicons name="trash-outline" size={22} color={hasInk ? colors.danger : colors.textMuted} />
        </Pressable>
      </View>

      <TextInput
        value={name}
        onChangeText={setName}
        placeholder="Name (e.g. Full signature, Initials)"
        placeholderTextColor={colors.textMuted}
        style={styles.input}
        returnKeyType="done"
      />

      <View style={styles.footer}>
        <Pressable style={styles.secondaryButton} onPress={() => router.back()} accessibilityRole="button">
          <Text style={styles.secondaryText}>Cancel</Text>
        </Pressable>
        <Pressable
          style={[styles.primaryButton, !hasInk && styles.disabled]}
          onPress={save}
          disabled={!hasInk}
          accessibilityRole="button"
        >
          <Ionicons name="checkmark" size={20} color="#fff" />
          <Text style={styles.primaryText}>Save signature</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    padding: 16,
    gap: 12,
  },
  hint: {
    color: colors.textMuted,
    fontSize: 14,
  },
  padWrapper: {
    flex: 1,
    minHeight: 180,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#fff',
    overflow: 'hidden',
  },
  optionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  spacer: {
    width: 12,
  },
  swatch: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatchActive: {
    borderColor: colors.accent,
  },
  widthButton: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  widthButtonActive: {
    backgroundColor: colors.accentSoft,
  },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.text,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingBottom: 12,
  },
  primaryButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingVertical: 14,
  },
  primaryText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  secondaryButton: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentSoft,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 20,
  },
  secondaryText: {
    color: colors.accent,
    fontSize: 16,
    fontWeight: '600',
  },
  disabled: {
    opacity: 0.5,
  },
});
