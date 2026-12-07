import React, { useState } from 'react';
import { Text, View, StyleSheet } from 'react-native';
import { PressableScale } from './PressableScale';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, fonts, typography, weights, radii } from '@/theme/tokens';
import type { IconName } from './icons';

/** Delimited group in the style of Android/iOS settings: a card with rows separated by lines. */
export function Group({ testID, children }: { testID?: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <View testID={testID} style={styles.group}>
      {children}
    </View>
  );
}

/** Settings row: icon, title, a short line and chevron. */
export function ListRow({ testID, icon, title, subtitle, onPress, divider = false }: {
  testID?: string;
  icon: IconName;
  title: string;
  subtitle?: string;
  onPress: () => void;
  divider?: boolean;
}): React.JSX.Element {
  return (
    <PressableScale testID={testID} accessibilityRole="button" onPress={onPress} style={[styles.row, divider && styles.divider]}>
      <Ionicons name={icon} size={22} color={colors.accent} />
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{title}</Text>
        {subtitle ? <Text style={styles.rowSub}>{subtitle}</Text> : null}
      </View>
      <Ionicons name="chevron-forward" size={20} color={colors.muted} />
    </PressableScale>
  );
}

/**
 * Collapsible group (advanced, developer): tappable header with icon, title and
 * chevron; the content is only mounted when open.
 */
export function Collapsible({ testID, toggleTestID, title, icon, subtitle, initiallyOpen = false, children }: {
  testID?: string;
  /** SPEC 0076: start open (e.g. a unit with faults). */
  initiallyOpen?: boolean;
  toggleTestID?: string;
  title: string;
  icon: IconName;
  subtitle?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <View style={styles.group}>
      <PressableScale testID={toggleTestID} accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((v) => !v)} style={styles.row}>
        <Ionicons name={icon} size={22} color={colors.muted} />
        <View style={styles.rowText}>
          <Text style={styles.collTitle}>{title}</Text>
          {subtitle ? <Text style={styles.rowSub}>{subtitle}</Text> : null}
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={22} color={colors.muted} />
      </PressableScale>
      {open ? (
        <View testID={testID} style={styles.collBody}>
          {children}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.md, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { color: colors.fg, fontFamily: fonts.body, fontSize: typography.body, fontWeight: '600' },
  rowSub: { color: colors.muted, fontFamily: fonts.body, fontSize: typography.caption },
  collTitle: { color: colors.fg, fontFamily: fonts.body, fontSize: typography.cardTitle, fontWeight: weights.cardTitle },
  collBody: { padding: spacing.lg, paddingTop: 0, gap: spacing.md },
});
