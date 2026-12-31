import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { radius, spacing, ThemeColors } from '../theme';

export interface PickerAnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

let latestAnchor: { rect: PickerAnchorRect; ts: number } | null = null;

export function recordPickerAnchor(rect: PickerAnchorRect) {
  latestAnchor = { rect, ts: Date.now() };
}

export function recordPickerAnchorFromEvent(e: GestureResponderEvent) {
  const pageX = e?.nativeEvent?.pageX;
  const pageY = e?.nativeEvent?.pageY;
  if (typeof pageX === 'number' && typeof pageY === 'number') {
    recordPickerAnchor({
      x: Math.max(12, pageX - 100),
      y: Math.max(12, pageY - 18),
      width: 200,
      height: 36,
    });
  }
}

export interface PickerOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  badge?: string;
  badgeBg?: string;
  badgeFg?: string;
  badgeBorder?: string;
  color?: string;
}

export interface PickerModalProps<T extends string = string> {
  visible: boolean;
  title: string;
  subtitle?: string;
  options: PickerOption<T>[];
  selectedValue: T;
  theme: ThemeColors;
  anchor?: PickerAnchorRect | null;
  onSelect: (value: T) => void;
  onClose: () => void;
}

export function PickerModal<T extends string = string>({
  visible,
  title,
  subtitle,
  options,
  selectedValue,
  theme,
  anchor,
  onSelect,
  onClose,
}: PickerModalProps<T>) {
  const insets = useSafeAreaInsets();
  const { width: winW, height: winH } = useWindowDimensions();
  const [resolvedAnchor, setResolvedAnchor] = useState<PickerAnchorRect | null>(
    null,
  );
  const animOpacity = useRef(new Animated.Value(0)).current;
  const animTranslateY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      if (anchor) {
        setResolvedAnchor(anchor);
      } else if (latestAnchor && Date.now() - latestAnchor.ts < 1500) {
        setResolvedAnchor(latestAnchor.rect);
      } else {
        setResolvedAnchor(null);
      }
    } else {
      setResolvedAnchor(null);
    }
  }, [visible, anchor]);

  const popoverLayout = resolvedAnchor
    ? (() => {
        const gap = 6;
        const safeTop = Math.max(8, insets.top + 6);
        const safeBottomMargin = Math.max(12, insets.bottom + 8);
        const safeBottom = winH - safeBottomMargin;
        const popoverWidth = Math.min(
          Math.max(resolvedAnchor.width, 224),
          winW - 24,
        );
        const left = Math.min(
          Math.max(12, resolvedAnchor.x),
          Math.max(12, winW - popoverWidth - 12),
        );
        const spaceBelow =
          safeBottom - (resolvedAnchor.y + resolvedAnchor.height + gap);
        const spaceAbove = resolvedAnchor.y - gap - safeTop;
        const maxAllowedHeight = Math.min(360, Math.floor(winH * 0.52));
        const estimatedH = 48 + options.length * 48;
        const placement: 'down' | 'up' =
          spaceBelow >= Math.min(estimatedH, 180) || spaceBelow >= spaceAbove
            ? 'down'
            : 'up';

        if (placement === 'down') {
          return {
            placement,
            style: {
              position: 'absolute' as const,
              left,
              width: popoverWidth,
              top: Math.max(
                safeTop,
                resolvedAnchor.y + resolvedAnchor.height + gap,
              ),
              maxHeight: Math.max(136, Math.min(maxAllowedHeight, spaceBelow)),
            },
          };
        }

        return {
          placement,
          style: {
            position: 'absolute' as const,
            left,
            width: popoverWidth,
            bottom: Math.max(
              safeBottomMargin,
              winH - (resolvedAnchor.y - gap),
            ),
            maxHeight: Math.max(136, Math.min(maxAllowedHeight, spaceAbove)),
          },
        };
      })()
    : null;

  useEffect(() => {
    if (!visible || !popoverLayout) {
      return;
    }
    animOpacity.setValue(0);
    animTranslateY.setValue(popoverLayout.placement === 'down' ? -6 : 6);
    Animated.parallel([
      Animated.timing(animOpacity, {
        toValue: 1,
        duration: 140,
        useNativeDriver: true,
      }),
      Animated.timing(animTranslateY, {
        toValue: 0,
        duration: 140,
        useNativeDriver: true,
      }),
    ]).start();
  }, [visible, popoverLayout?.placement, animOpacity, animTranslateY]);

  const isPopover = popoverLayout !== null;

  const renderOptions = () => (
    <FlatList
      data={options}
      keyExtractor={(opt) => opt.value}
      style={styles.list}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={isPopover}
      renderItem={({ item: opt }) => {
        const selected = opt.value === selectedValue;
        return (
          <TouchableOpacity
            activeOpacity={0.72}
            onPress={() => {
              onSelect(opt.value);
              onClose();
            }}
            style={[
              isPopover ? styles.popoverOption : styles.option,
              {
                backgroundColor: selected ? theme.primaryMuted : 'transparent',
                borderBottomColor: theme.borderSubtle,
              },
            ]}
          >
            {opt.color ? (
              <View
                style={[styles.colorDot, { backgroundColor: opt.color }]}
              />
            ) : null}

            <View style={styles.optionTextWrap}>
              <View style={styles.optionLabelRow}>
                <Text
                  numberOfLines={2}
                  style={[
                    isPopover ? styles.popoverOptionLabel : styles.optionLabel,
                    {
                      color: selected ? theme.primary : theme.text,
                      fontWeight: selected ? '700' : '500',
                    },
                  ]}
                >
                  {opt.label}
                </Text>
                {opt.badge ? (
                  <View
                    style={[
                      styles.badge,
                      {
                        backgroundColor: opt.badgeBg ?? theme.surfaceAlt,
                        borderColor: opt.badgeBorder ?? theme.borderSubtle,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.badgeText,
                        {
                          color: opt.badgeFg ?? theme.textSecondary,
                        },
                      ]}
                    >
                      {opt.badge}
                    </Text>
                  </View>
                ) : null}
              </View>

              {opt.description ? (
                <Text style={[styles.optionDesc, { color: theme.textMuted }]}>
                  {opt.description}
                </Text>
              ) : null}
            </View>

            {selected ? (
              <Ionicons name="checkmark" size={18} color={theme.primary} />
            ) : null}
          </TouchableOpacity>
        );
      }}
    />
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType={isPopover ? 'none' : 'fade'}
      onRequestClose={onClose}
    >
      <View style={isPopover ? styles.popoverOverlay : styles.overlay}>
        <Pressable
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: isPopover ? 'rgba(0,0,0,0.28)' : theme.backdrop,
            },
          ]}
          onPress={onClose}
        />
        {isPopover ? (
          <Animated.View
            style={[
              styles.popoverCard,
              popoverLayout.style,
              {
                backgroundColor: theme.surfaceElevated,
                borderColor: theme.border,
                opacity: animOpacity,
                transform: [{ translateY: animTranslateY }],
              },
            ]}
          >
            <View
              style={[
                styles.popoverHeader,
                { borderBottomColor: theme.divider },
              ]}
            >
              <View style={styles.headerTextWrap}>
                <Text
                  numberOfLines={1}
                  style={[styles.popoverTitle, { color: theme.text }]}
                >
                  {title}
                </Text>
                {subtitle ? (
                  <Text
                    numberOfLines={2}
                    style={[styles.subtitle, { color: theme.textMuted }]}
                  >
                    {subtitle}
                  </Text>
                ) : null}
              </View>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={onClose}
                hitSlop={8}
                style={[
                  styles.popoverCloseBtn,
                  { backgroundColor: theme.surfaceAlt },
                ]}
                accessibilityLabel="Đóng"
              >
                <Ionicons name="close" size={16} color={theme.textSecondary} />
              </TouchableOpacity>
            </View>
            {renderOptions()}
          </Animated.View>
        ) : (
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: theme.surfaceElevated,
                borderColor: theme.border,
                paddingBottom: Math.max(spacing.lg, insets.bottom + spacing.sm),
              },
            ]}
          >
            <View style={[styles.handle, { backgroundColor: theme.border }]} />

            <View style={[styles.header, { borderBottomColor: theme.divider }]}>
              <View style={styles.headerTextWrap}>
                <Text style={[styles.title, { color: theme.text }]}>
                  {title}
                </Text>
                {subtitle ? (
                  <Text style={[styles.subtitle, { color: theme.textMuted }]}>
                    {subtitle}
                  </Text>
                ) : null}
              </View>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={onClose}
                hitSlop={8}
                style={[styles.closeBtn, { backgroundColor: theme.surfaceAlt }]}
                accessibilityLabel="Đóng"
              >
                <Ionicons name="close" size={20} color={theme.textSecondary} />
              </TouchableOpacity>
            </View>

            {renderOptions()}
          </View>
        )}
      </View>
    </Modal>
  );
}

export interface PickerRowProps {
  label: string;
  valueLabel: string;
  description?: string;
  theme: ThemeColors;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
}

export function PickerRow({
  label,
  valueLabel,
  description,
  theme,
  onPress,
  style,
  disabled = false,
}: PickerRowProps) {
  const containerRef = useRef<View>(null);

  const handlePress = (e: GestureResponderEvent) => {
    const node = containerRef.current;
    if (node && typeof node.measureInWindow === 'function') {
      node.measureInWindow((x, y, width, height) => {
        if (width > 0 && height > 0) {
          recordPickerAnchor({ x, y, width, height });
        } else {
          recordPickerAnchorFromEvent(e);
        }
        onPress();
      });
      return;
    }
    recordPickerAnchorFromEvent(e);
    onPress();
  };

  return (
    <View ref={containerRef} collapsable={false}>
      <TouchableOpacity
        activeOpacity={0.75}
        disabled={disabled}
        onPress={handlePress}
        style={[
          styles.row,
          {
            backgroundColor: theme.surfaceAlt,
            borderColor: theme.borderSubtle,
            opacity: disabled ? 0.55 : 1,
          },
          style,
        ]}
      >
        <View style={styles.rowLeft}>
          <Text style={[styles.rowLabel, { color: theme.text }]}>{label}</Text>
          {description ? (
            <Text style={[styles.rowDesc, { color: theme.textMuted }]}>
              {description}
            </Text>
          ) : null}
        </View>
        <View style={styles.rowRight}>
          <Text
            numberOfLines={1}
            style={[styles.rowValue, { color: theme.primary }]}
          >
            {valueLabel}
          </Text>
          <Ionicons name="chevron-forward" size={16} color={theme.textMuted} />
        </View>
      </TouchableOpacity>
    </View>
  );
}

export interface PickerTriggerProps {
  label: string;
  active?: boolean;
  theme: ThemeColors;
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  style?: StyleProp<ViewStyle>;
}

export function PickerTrigger({
  label,
  active = false,
  theme,
  onPress,
  icon,
  style,
}: PickerTriggerProps) {
  const containerRef = useRef<View>(null);

  const handlePress = (e: GestureResponderEvent) => {
    const node = containerRef.current;
    if (node && typeof node.measureInWindow === 'function') {
      node.measureInWindow((x, y, width, height) => {
        if (width > 0 && height > 0) {
          recordPickerAnchor({ x, y, width, height });
        } else {
          recordPickerAnchorFromEvent(e);
        }
        onPress();
      });
      return;
    }
    recordPickerAnchorFromEvent(e);
    onPress();
  };

  return (
    <View ref={containerRef} collapsable={false} style={styles.triggerWrap}>
      <TouchableOpacity
        activeOpacity={0.78}
        onPress={handlePress}
        style={[
          styles.trigger,
          {
            backgroundColor: active ? theme.primaryMuted : theme.surfaceAlt,
            borderColor: active ? theme.primary : theme.borderSubtle,
          },
          style,
        ]}
      >
        {icon ? (
          <Ionicons
            name={icon}
            size={14}
            color={active ? theme.primary : theme.textMuted}
          />
        ) : null}
        <Text
          numberOfLines={1}
          style={[
            styles.triggerText,
            { color: active ? theme.primary : theme.textSecondary },
          ]}
        >
          {label}
        </Text>
        <Ionicons
          name="chevron-down"
          size={14}
          color={active ? theme.primary : theme.textMuted}
        />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  popoverOverlay: {
    flex: 1,
  },
  popoverCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 12,
  },
  popoverHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  popoverTitle: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  popoverCloseBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  popoverOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 3,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: spacing.sm,
  },
  popoverOptionLabel: {
    fontSize: 14,
    flexShrink: 1,
  },
  sheet: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm,
    maxHeight: '68%',
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: spacing.xs,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTextWrap: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 16.5,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 16,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    flexGrow: 0,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: spacing.md,
  },
  colorDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  optionTextWrap: {
    flex: 1,
    gap: 2,
  },
  optionLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  optionLabel: {
    fontSize: 15,
    flexShrink: 1,
  },
  optionDesc: {
    fontSize: 12,
    lineHeight: 17,
  },
  badge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.xs,
    borderWidth: StyleSheet.hairlineWidth,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 3,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  rowLeft: {
    flex: 1,
    gap: 2,
  },
  rowLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  rowDesc: {
    fontSize: 11.5,
    lineHeight: 16,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    maxWidth: '48%',
  },
  rowValue: {
    fontSize: 13.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  triggerWrap: {
    flex: 1,
    minWidth: 0,
  },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 7,
    borderRadius: radius.md,
    borderWidth: 1,
    minWidth: 0,
  },
  triggerText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
  },
});
