import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { colors } from '@/theme';

type IconSet = 'ionicons' | 'material';

type Props = {
  icon: string;
  iconSet?: IconSet;
  label?: string;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
  color?: string;
  accessibilityLabel?: string;
};

export function ToolButton({ icon, iconSet = 'ionicons', label, active, disabled, onPress, color, accessibilityLabel }: Props) {
  const tint = disabled ? colors.toolbarMuted : active ? colors.accent : (color ?? colors.toolbarText);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label ?? icon}
      accessibilityState={{ selected: !!active, disabled: !!disabled }}
      style={({ pressed }) => [styles.button, active && styles.active, pressed && styles.pressed]}
    >
      {iconSet === 'material' ? (
        <MaterialCommunityIcons name={icon as never} size={22} color={tint} />
      ) : (
        <Ionicons name={icon as never} size={22} color={tint} />
      )}
      {label ? <Text style={[styles.label, { color: tint }]}>{label}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 8,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  active: {
    backgroundColor: 'rgba(37, 99, 235, 0.18)',
  },
  pressed: {
    opacity: 0.6,
  },
  label: {
    fontSize: 10,
    marginTop: 2,
  },
});
