import React, { useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  Deck,
  DeckConfig,
  formatStepsString,
  parseStepsString,
  SRSAlgorithm,
} from '../../core';
import { radius, spacing, ThemeColors, typography } from '../theme';

interface DeckOptionsFormProps {
  deck: Deck;
  theme: ThemeColors;
  saving: boolean;
  exporting: boolean;
  onSave: (updates: {
    name: string;
    description: string;
    config: DeckConfig;
  }) => Promise<void> | void;
  onExportApkg: () => void;
  onResetDeck: () => void;
  onDeleteDeck: () => void;
}

export function DeckOptionsForm({
  deck,
  theme,
  saving,
  exporting,
  onSave,
  onExportApkg,
  onResetDeck,
  onDeleteDeck,
}: DeckOptionsFormProps) {
  const [name, setName] = useState(deck.name);
  const [description, setDescription] = useState(deck.description);
  const [algorithm, setAlgorithm] = useState<SRSAlgorithm>(deck.config.algorithm);
  const [newCardsPerDay, setNewCardsPerDay] = useState(
    String(deck.config.newCardsPerDay)
  );
  const [maxReviewsPerDay, setMaxReviewsPerDay] = useState(
    String(deck.config.maxReviewsPerDay)
  );
  const [learningSteps, setLearningSteps] = useState(
    formatStepsString(deck.config.learningSteps)
  );
  const [relearningSteps, setRelearningSteps] = useState(
    formatStepsString(deck.config.relearningSteps)
  );
  const [graduatingInterval, setGraduatingInterval] = useState(
    String(deck.config.graduatingIntervalDays)
  );
  const [easyInterval, setEasyInterval] = useState(
    String(deck.config.easyIntervalDays)
  );
  const [desiredRetention, setDesiredRetention] = useState(
    deck.config.desiredRetention.toFixed(2)
  );
  const [startingEase, setStartingEase] = useState(
    Math.round(deck.config.startingEase * 100).toString()
  );
  const [intervalModifier, setIntervalModifier] = useState(
    Math.round(deck.config.intervalModifier * 100).toString()
  );
  const [easyBonus, setEasyBonus] = useState(
    Math.round(deck.config.easyBonus * 100).toString()
  );
  const [hardMultiplier, setHardMultiplier] = useState(
    Math.round(deck.config.hardIntervalMultiplier * 100).toString()
  );
  const [leechThreshold, setLeechThreshold] = useState(
    String(deck.config.leechThreshold)
  );
  const [maxIntervalDays, setMaxIntervalDays] = useState(
    String(deck.config.maxIntervalDays)
  );
  const [autoPlayFrontAudio, setAutoPlayFrontAudio] = useState(
    Boolean(deck.config.autoPlayFrontAudio)
  );
  const [autoPlayBackAudio, setAutoPlayBackAudio] = useState(
    Boolean(deck.config.autoPlayBackAudio)
  );

  const parseNum = (raw: string, fallback: number, min: number, max: number) => {
    const n = Number(raw.replace(',', '.'));
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  };

  const handleSave = () => {
    const parsedLearn = parseStepsString(learningSteps);
    const parsedRelearn = parseStepsString(relearningSteps);
    const nextRetention = parseNum(desiredRetention, 0.9, 0.7, 0.97);

    const nextConfig: DeckConfig = {
      ...deck.config,
      algorithm,
      newCardsPerDay: Math.round(parseNum(newCardsPerDay, 20, 0, 9999)),
      maxReviewsPerDay: Math.round(parseNum(maxReviewsPerDay, 200, 0, 9999)),
      learningSteps: parsedLearn.length > 0 ? parsedLearn : [1, 10],
      relearningSteps: parsedRelearn.length > 0 ? parsedRelearn : [10],
      graduatingIntervalDays: Math.round(
        parseNum(graduatingInterval, 1, 1, 365)
      ),
      easyIntervalDays: Math.round(parseNum(easyInterval, 4, 1, 365)),
      desiredRetention: Math.round(nextRetention * 100) / 100,
      startingEase: parseNum(startingEase, 250, 130, 500) / 100,
      intervalModifier: parseNum(intervalModifier, 100, 50, 200) / 100,
      easyBonus: parseNum(easyBonus, 130, 100, 300) / 100,
      hardIntervalMultiplier: parseNum(hardMultiplier, 120, 50, 200) / 100,
      leechThreshold: Math.round(parseNum(leechThreshold, 8, 2, 50)),
      maxIntervalDays: Math.round(parseNum(maxIntervalDays, 36500, 30, 36500)),
      autoPlayFrontAudio,
      autoPlayBackAudio,
    };

    void onSave({
      name: name.trim() || deck.name,
      description: description.trim(),
      config: nextConfig,
    });
  };

  const adjustRetention = (delta: number) => {
    const cur = parseNum(desiredRetention, 0.9, 0.7, 0.97);
    const next = Math.max(0.7, Math.min(0.97, Math.round((cur + delta) * 100) / 100));
    setDesiredRetention(next.toFixed(2));
  };

  const inputStyle = [
    styles.input,
    {
      backgroundColor: theme.surfaceAlt,
      color: theme.text,
      borderColor: theme.borderSubtle,
    },
  ];

  return (
    <View style={styles.root}>
      {/* Basic info */}
      <View
        style={[
          styles.sectionCard,
          { backgroundColor: theme.card, borderColor: theme.borderSubtle },
        ]}
      >
        <Text style={[styles.sectionTitle, { color: theme.text }]}>
          Thông tin bộ thẻ
        </Text>
        <View style={styles.field}>
          <Text style={[styles.label, { color: theme.textSecondary }]}>
            Tên bộ thẻ
          </Text>
          <TextInput
            value={name}
            onChangeText={setName}
            style={inputStyle}
            placeholder="Nhập tên bộ thẻ"
            placeholderTextColor={theme.textMuted}
          />
        </View>
        <View style={styles.field}>
          <Text style={[styles.label, { color: theme.textSecondary }]}>
            Mô tả
          </Text>
          <TextInput
            value={description}
            onChangeText={setDescription}
            style={inputStyle}
            placeholder="Mô tả ngắn (tùy chọn)"
            placeholderTextColor={theme.textMuted}
          />
        </View>
      </View>

      {/* Algorithm Selector */}
      <View
        style={[
          styles.sectionCard,
          { backgroundColor: theme.card, borderColor: theme.borderSubtle },
        ]}
      >
        <Text style={[styles.sectionTitle, { color: theme.text }]}>
          Thuật toán lặp lại ngắt quãng (SRS)
        </Text>
        <View style={styles.segmentRow}>
          {(['fsrs', 'sm2'] as SRSAlgorithm[]).map((alg) => {
            const active = algorithm === alg;
            return (
              <TouchableOpacity
                key={alg}
                activeOpacity={0.8}
                onPress={() => setAlgorithm(alg)}
                style={[
                  styles.segmentBtn,
                  {
                    backgroundColor: active
                      ? theme.primaryMuted
                      : theme.surfaceAlt,
                    borderColor: active ? theme.primary : theme.borderSubtle,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.segmentTitle,
                    { color: active ? theme.primary : theme.text },
                  ]}
                >
                  {alg === 'fsrs' ? 'FSRS-4.5 / 5' : 'SM-2 (Anki cổ điển)'}
                </Text>
                <Text
                  style={[
                    styles.segmentSub,
                    { color: theme.textSecondary },
                  ]}
                >
                  {alg === 'fsrs'
                    ? 'Tối ưu trí nhớ hiện đại'
                    : 'Hệ số dễ (Ease Factor)'}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Daily limits */}
      <View
        style={[
          styles.sectionCard,
          { backgroundColor: theme.card, borderColor: theme.borderSubtle },
        ]}
      >
        <Text style={[styles.sectionTitle, { color: theme.text }]}>
          Giới hạn hàng ngày
        </Text>
        <View style={styles.twoCol}>
          <View style={styles.col}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Thẻ mới / ngày
            </Text>
            <TextInput
              value={newCardsPerDay}
              onChangeText={setNewCardsPerDay}
              keyboardType="numeric"
              style={inputStyle}
            />
          </View>
          <View style={styles.col}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Ôn tập tối đa / ngày
            </Text>
            <TextInput
              value={maxReviewsPerDay}
              onChangeText={setMaxReviewsPerDay}
              keyboardType="numeric"
              style={inputStyle}
            />
          </View>
        </View>
      </View>

      {/* Learning & Relearning Steps */}
      <View
        style={[
          styles.sectionCard,
          { backgroundColor: theme.card, borderColor: theme.borderSubtle },
        ]}
      >
        <Text style={[styles.sectionTitle, { color: theme.text }]}>
          Bước học & Tốt nghiệp
        </Text>
        <View style={styles.twoCol}>
          <View style={styles.col}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Bước học (phút)
            </Text>
            <TextInput
              value={learningSteps}
              onChangeText={setLearningSteps}
              style={inputStyle}
              placeholder="1 10"
              placeholderTextColor={theme.textMuted}
            />
          </View>
          <View style={styles.col}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Bước học lại (phút)
            </Text>
            <TextInput
              value={relearningSteps}
              onChangeText={setRelearningSteps}
              style={inputStyle}
              placeholder="10"
              placeholderTextColor={theme.textMuted}
            />
          </View>
        </View>
        <View style={[styles.twoCol, { marginTop: spacing.md }]}>
          <View style={styles.col}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Tốt nghiệp (ngày)
            </Text>
            <TextInput
              value={graduatingInterval}
              onChangeText={setGraduatingInterval}
              keyboardType="numeric"
              style={inputStyle}
            />
          </View>
          <View style={styles.col}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Khoảng Dễ (ngày)
            </Text>
            <TextInput
              value={easyInterval}
              onChangeText={setEasyInterval}
              keyboardType="numeric"
              style={inputStyle}
            />
          </View>
        </View>
      </View>

      {/* FSRS Options */}
      {algorithm === 'fsrs' ? (
        <View
          style={[
            styles.sectionCard,
            { backgroundColor: theme.card, borderColor: theme.borderSubtle },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: theme.text }]}>
            Thông số FSRS
          </Text>
          <Text style={[styles.label, { color: theme.textSecondary }]}>
            Tỷ lệ ghi nhớ mong muốn (0.70 – 0.97)
          </Text>
          <View style={styles.stepperRow}>
            <TouchableOpacity
              onPress={() => adjustRetention(-0.01)}
              style={[
                styles.stepperBtn,
                { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
              ]}
            >
              <Ionicons name="remove" size={18} color={theme.text} />
            </TouchableOpacity>
            <TextInput
              value={desiredRetention}
              onChangeText={setDesiredRetention}
              keyboardType="decimal-pad"
              style={[inputStyle, styles.stepperInput]}
            />
            <TouchableOpacity
              onPress={() => adjustRetention(0.01)}
              style={[
                styles.stepperBtn,
                { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
              ]}
            >
              <Ionicons name="add" size={18} color={theme.text} />
            </TouchableOpacity>
          </View>
          <Text style={[styles.helperText, { color: theme.textMuted }]}>
            Khuyến nghị: 0.90 (tăng lên 0.93–0.95 nếu ôn thi gấp, giảm xuống
            0.85 để bớt thẻ ôn).
          </Text>
        </View>
      ) : (
        <View
          style={[
            styles.sectionCard,
            { backgroundColor: theme.card, borderColor: theme.borderSubtle },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: theme.text }]}>
            Thông số SM-2
          </Text>
          <View style={styles.twoCol}>
            <View style={styles.col}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>
                Độ dễ ban đầu (%)
              </Text>
              <TextInput
                value={startingEase}
                onChangeText={setStartingEase}
                keyboardType="numeric"
                style={inputStyle}
              />
            </View>
            <View style={styles.col}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>
                Hệ số khoảng (%)
              </Text>
              <TextInput
                value={intervalModifier}
                onChangeText={setIntervalModifier}
                keyboardType="numeric"
                style={inputStyle}
              />
            </View>
          </View>
          <View style={[styles.twoCol, { marginTop: spacing.md }]}>
            <View style={styles.col}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>
                Thưởng Dễ (%)
              </Text>
              <TextInput
                value={easyBonus}
                onChangeText={setEasyBonus}
                keyboardType="numeric"
                style={inputStyle}
              />
            </View>
            <View style={styles.col}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>
                Hệ số Khó (%)
              </Text>
              <TextInput
                value={hardMultiplier}
                onChangeText={setHardMultiplier}
                keyboardType="numeric"
                style={inputStyle}
              />
            </View>
          </View>
        </View>
      )}

      {/* Audio TTS */}
      <View
        style={[
          styles.sectionCard,
          { backgroundColor: theme.card, borderColor: theme.borderSubtle },
        ]}
      >
        <Text style={[styles.sectionTitle, { color: theme.text }]}>
          Âm thanh tự động khi ôn tập (TTS)
        </Text>
        <View style={styles.switchRow}>
          <View style={styles.switchTextWrap}>
            <Text style={[styles.switchLabel, { color: theme.text }]}>
              Tự đọc khi mở mặt trước
            </Text>
            <Text style={[styles.helperText, { color: theme.textMuted }]}>
              Phát âm từ vựng ngay khi thẻ xuất hiện
            </Text>
          </View>
          <Switch
            value={autoPlayFrontAudio}
            onValueChange={setAutoPlayFrontAudio}
            trackColor={{ false: theme.border, true: theme.primary + '88' }}
            thumbColor={autoPlayFrontAudio ? theme.primary : theme.surface}
          />
        </View>
        <View
          style={[
            styles.switchRow,
            styles.switchRowBorder,
            { borderTopColor: theme.divider },
          ]}
        >
          <View style={styles.switchTextWrap}>
            <Text style={[styles.switchLabel, { color: theme.text }]}>
              Tự đọc khi lật mặt sau
            </Text>
            <Text style={[styles.helperText, { color: theme.textMuted }]}>
              Đọc câu ví dụ (hoặc từ vựng) khi hiện đáp án
            </Text>
          </View>
          <Switch
            value={autoPlayBackAudio}
            onValueChange={setAutoPlayBackAudio}
            trackColor={{ false: theme.border, true: theme.primary + '88' }}
            thumbColor={autoPlayBackAudio ? theme.primary : theme.surface}
          />
        </View>
      </View>

      {/* Advanced / Leech */}
      <View
        style={[
          styles.sectionCard,
          { backgroundColor: theme.card, borderColor: theme.borderSubtle },
        ]}
      >
        <Text style={[styles.sectionTitle, { color: theme.text }]}>
          Nâng cao & Thẻ khó nhớ (Leech)
        </Text>
        <View style={styles.twoCol}>
          <View style={styles.col}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Ngưỡng Leech (lần quên)
            </Text>
            <TextInput
              value={leechThreshold}
              onChangeText={setLeechThreshold}
              keyboardType="numeric"
              style={inputStyle}
            />
          </View>
          <View style={styles.col}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>
              Khoảng tối đa (ngày)
            </Text>
            <TextInput
              value={maxIntervalDays}
              onChangeText={setMaxIntervalDays}
              keyboardType="numeric"
              style={inputStyle}
            />
          </View>
        </View>
      </View>

      {/* Save button */}
      <TouchableOpacity
        activeOpacity={0.85}
        disabled={saving}
        onPress={handleSave}
        style={[styles.primaryBtn, { backgroundColor: theme.primary }]}
      >
        {saving ? (
          <ActivityIndicator color={theme.primaryText} />
        ) : (
          <>
            <Ionicons
              name="checkmark-circle-outline"
              size={20}
              color={theme.primaryText}
            />
            <Text style={[styles.primaryBtnText, { color: theme.primaryText }]}>
              Lưu cài đặt bộ thẻ
            </Text>
          </>
        )}
      </TouchableOpacity>

      {/* Export / Reset / Delete */}
      <View
        style={[
          styles.sectionCard,
          { backgroundColor: theme.card, borderColor: theme.borderSubtle },
        ]}
      >
        <Text style={[styles.sectionTitle, { color: theme.text }]}>
          Dữ liệu bộ thẻ
        </Text>
        <TouchableOpacity
          activeOpacity={0.8}
          disabled={exporting}
          onPress={onExportApkg}
          style={[
            styles.actionRowBtn,
            {
              backgroundColor: theme.primaryMuted,
              borderColor: theme.primary + '33',
            },
          ]}
        >
          {exporting ? (
            <ActivityIndicator size="small" color={theme.primary} />
          ) : (
            <Ionicons name="share-outline" size={19} color={theme.primary} />
          )}
          <Text style={[styles.actionRowText, { color: theme.primary }]}>
            Xuất bộ thẻ sang file Anki (.apkg)
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.8}
          onPress={onResetDeck}
          style={[
            styles.actionRowBtn,
            {
              backgroundColor: theme.warningBg,
              borderColor: theme.warning + '33',
            },
          ]}
        >
          <Ionicons name="refresh-outline" size={19} color={theme.warning} />
          <Text style={[styles.actionRowText, { color: theme.warning }]}>
            Đặt lại tiến độ học về ban đầu
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.8}
          onPress={onDeleteDeck}
          style={[
            styles.actionRowBtn,
            {
              backgroundColor: theme.dangerBg,
              borderColor: theme.danger + '33',
            },
          ]}
        >
          <Ionicons name="trash-outline" size={19} color={theme.danger} />
          <Text style={[styles.actionRowText, { color: theme.danger }]}>
            Xóa bộ thẻ này
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.lg,
  },
  sectionCard: {
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  sectionTitle: {
    ...typography.sectionTitle,
    fontSize: 15.5,
    marginBottom: 2,
  },
  field: {
    gap: 5,
    marginTop: 2,
  },
  label: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  input: {
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    fontSize: 15,
  },
  twoCol: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  switchRowBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.md,
  },
  switchTextWrap: {
    flex: 1,
    gap: 2,
  },
  switchLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  col: {
    flex: 1,
    gap: 5,
  },
  segmentRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  segmentBtn: {
    flex: 1,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1.5,
    gap: 3,
  },
  segmentTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  segmentSub: {
    fontSize: 11.5,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  stepperBtn: {
    width: 42,
    height: 42,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperInput: {
    flex: 1,
    textAlign: 'center',
    fontWeight: '700',
  },
  helperText: {
    fontSize: 12,
    lineHeight: 17,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md + 2,
    borderRadius: radius.md,
  },
  primaryBtnText: {
    fontSize: 15.5,
    fontWeight: '700',
  },
  actionRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 4,
  },
  actionRowText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
