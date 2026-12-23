import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { JsStack } from '../../src/ui/navigation/JsStack';
import { Deck, DeckConfig, shareDeckAsApkg } from '../../src/core';
import { useApp } from '../../src/ui/context/AppContext';
import { DeckOptionsForm } from '../../src/ui/components/DeckOptionsForm';
import { EmptyState } from '../../src/ui/components/EmptyState';
import { spacing } from '../../src/ui/theme';

export default function DeckSettingsScreen() {
  const { deckId } = useLocalSearchParams<{ deckId: string }>();
  const router = useRouter();
  const { repo, theme, bumpDataVersion } = useApp();

  const [deck, setDeck] = useState<Deck | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let active = true;
    if (!repo || !deckId) {
      setLoading(false);
      return;
    }
    setLoadError(null);
    repo
      .getDeckById(String(deckId))
      .then((d) => {
        if (active) setDeck(d);
      })
      .catch((err) => {
        if (active) {
          setLoadError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [repo, deckId]);

  const handleSave = async (updates: {
    name: string;
    description: string;
    config: DeckConfig;
  }) => {
    if (!repo || !deck) return;
    setSaving(true);
    try {
      const updated = await repo.updateDeck(deck.id, updates);
      if (updated) setDeck(updated);
      bumpDataVersion();
      Alert.alert('Đã lưu', 'Cài đặt bộ thẻ đã được cập nhật thành công.');
    } catch (err) {
      Alert.alert(
        'Lỗi lưu cài đặt',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSaving(false);
    }
  };

  const handleExportApkg = async () => {
    if (!repo || !deck || exporting) return;
    setExporting(true);
    try {
      const res = await shareDeckAsApkg(repo, deck.id);
      Alert.alert(
        'Xuất thành công',
        `Đã tạo file Anki .apkg (${res.cardCount} thẻ).`
      );
    } catch (err) {
      Alert.alert(
        'Không thể xuất .apkg',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setExporting(false);
    }
  };

  const handleResetDeck = () => {
    if (!repo || !deck) return;
    Alert.alert(
      'Đặt lại tiến độ?',
      `Toàn bộ lịch sử ôn tập của "${deck.name}" sẽ bị xóa và mọi thẻ trở về trạng thái Mới.`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Đặt lại',
          style: 'destructive',
          onPress: async () => {
            await repo.resetDeckProgress(deck.id);
            bumpDataVersion();
            Alert.alert('Hoàn tất', 'Đã đặt lại toàn bộ thẻ về trạng thái Mới.');
          },
        },
      ]
    );
  };

  const handleDeleteDeck = () => {
    if (!repo || !deck) return;
    Alert.alert(
      'Xóa bộ thẻ?',
      `Bộ thẻ "${deck.name}" và tất cả flashcard bên trong sẽ bị xóa vĩnh viễn.`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Xóa',
          style: 'destructive',
          onPress: async () => {
            await repo.deleteDeck(deck.id);
            bumpDataVersion();
            router.replace('/(tabs)/decks');
          },
        },
      ]
    );
  };

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: theme.background }]}>
        <JsStack.Screen options={{ title: 'Cài đặt bộ thẻ' }} />
        <ActivityIndicator size="large" color={theme.primary} />
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <JsStack.Screen options={{ title: 'Cài đặt bộ thẻ' }} />
        <EmptyState
          theme={theme}
          icon="alert-circle-outline"
          title="Không thể tải cài đặt bộ thẻ"
          subtitle={loadError}
          actionLabel="Quay lại"
          onAction={() => router.back()}
        />
      </View>
    );
  }

  if (!deck) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <JsStack.Screen options={{ title: 'Cài đặt bộ thẻ' }} />
        <EmptyState
          theme={theme}
          icon="layers-outline"
          title="Không tìm thấy bộ thẻ"
          actionLabel="Quay lại"
          onAction={() => router.back()}
        />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <JsStack.Screen
        options={{
          title: `Tùy chọn · ${deck.name}`,
        }}
      />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <DeckOptionsForm
          deck={deck}
          theme={theme}
          saving={saving}
          exporting={exporting}
          onSave={handleSave}
          onExportApkg={() => void handleExportApkg()}
          onResetDeck={handleResetDeck}
          onDeleteDeck={handleDeleteDeck}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl * 1.5,
  },
});
