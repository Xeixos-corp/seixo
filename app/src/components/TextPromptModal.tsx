import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useAppTheme } from '../theme/ThemeProvider';

type Props = {
  visible: boolean;
  title: string;
  message?: string;
  initialValue?: string;
  cancelLabel: string;
  saveLabel: string;
  onCancel: () => void;
  onSave: (value: string) => void;
};

/**
 * A question with a text field, for Android.
 *
 * iOS has Alert.prompt for this; Android has nothing built in, so this draws
 * the same thing: a title, a line of explanation, a field and two buttons.
 */
export function TextPromptModal({ visible, title, message, initialValue, cancelLabel, saveLabel, onCancel, onSave }: Props) {
  const { colors } = useAppTheme();
  const [value, setValue] = useState(initialValue ?? '');

  // Each time it opens, it starts from the current name, not from what was
  // typed the last time it was dismissed.
  useEffect(() => {
    if (visible) setValue(initialValue ?? '');
  }, [visible, initialValue]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.backdrop} onPress={onCancel}>
        <Pressable style={[styles.card, { backgroundColor: colors.surface }]} onPress={() => undefined}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
          {message ? <Text style={[styles.message, { color: colors.textSecondary }]}>{message}</Text> : null}
          <TextInput
            value={value}
            onChangeText={setValue}
            autoFocus
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
            onSubmitEditing={() => onSave(value)}
            returnKeyType="done"
          />
          <View style={styles.buttons}>
            <Pressable onPress={onCancel} hitSlop={8} accessibilityRole="button">
              <Text style={[styles.button, { color: colors.textSecondary }]}>{cancelLabel}</Text>
            </Pressable>
            <Pressable onPress={() => onSave(value)} hitSlop={8} accessibilityRole="button">
              <Text style={[styles.button, { color: colors.accent }]}>{saveLabel}</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    borderRadius: 16,
    padding: 20,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 8,
  },
  message: {
    fontSize: 15,
    marginBottom: 12,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  buttons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 24,
    marginTop: 16,
  },
  button: {
    fontSize: 16,
    fontWeight: '600',
  },
});
