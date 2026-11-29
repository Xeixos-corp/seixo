import React from 'react';
import { Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, type AlertButton } from 'react-native';
import { initialWindowMetrics } from 'react-native-safe-area-context';
import { create } from 'zustand';
import { useAppTheme } from '../theme/ThemeProvider';

/**
 * Menus that work on both platforms.
 *
 * The app's menus are Alert.alert with several buttons, which iOS draws as a
 * list of any length. Android's dialog takes at most three buttons and drops
 * the rest without a word: the attachment menu lost "Share location", and the
 * message menu half of its actions. On Android these menus are drawn here
 * instead, as a sheet from the bottom of the screen; iOS keeps its own.
 */
type MenuState = {
  title?: string;
  message?: string;
  buttons: AlertButton[];
};

const useMenuStore = create<{ menu: MenuState | null }>(() => ({ menu: null }));

export function showMenu(title: string | undefined, message: string | undefined, buttons: AlertButton[]): void {
  if (Platform.OS === 'ios') {
    Alert.alert(title ?? '', message, buttons);
    return;
  }
  useMenuStore.setState({ menu: { title, message, buttons } });
}

function close() {
  useMenuStore.setState({ menu: null });
}

/** Mounted once, near the root of the app. Draws nothing on iOS. */
export function MenuSheetHost() {
  const menu = useMenuStore((state) => state.menu);
  const { colors } = useAppTheme();
  // Mounted outside any SafeAreaProvider, so the launch-time insets: the
  // gesture bar's height does not change while the app runs.
  const bottomInset = initialWindowMetrics?.insets.bottom ?? 0;
  if (Platform.OS === 'ios') return null;

  const cancel = menu?.buttons.find((button) => button.style === 'cancel');
  const actions = menu?.buttons.filter((button) => button.style !== 'cancel') ?? [];

  // Closed before the action runs: an action that opens another menu (React
  // opens the emoji list) must not have it replaced by this one closing.
  const run = (button: AlertButton | undefined) => {
    close();
    button?.onPress?.();
  };

  return (
    <Modal visible={menu !== null} transparent animationType="slide" onRequestClose={() => run(cancel)}>
      <Pressable style={styles.backdrop} onPress={() => run(cancel)}>
        <Pressable
          style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: 12 + bottomInset }]}
          onPress={() => undefined}
        >
          {menu?.title ? <Text style={[styles.title, { color: colors.textSecondary }]}>{menu.title}</Text> : null}
          {menu?.message ? <Text style={[styles.message, { color: colors.textSecondary }]}>{menu.message}</Text> : null}
          <ScrollView style={styles.list} bounces={false}>
            {actions.map((button, index) => (
              <Pressable
                key={`${index}-${button.text}`}
                onPress={() => run(button)}
                style={({ pressed }) => [
                  styles.item,
                  { borderTopColor: colors.border },
                  pressed && { backgroundColor: colors.surfaceAlt },
                ]}
                accessibilityRole="button"
              >
                <Text
                  style={[
                    styles.itemText,
                    { color: button.style === 'destructive' ? colors.danger : colors.accent },
                  ]}
                >
                  {button.text}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          {cancel ? (
            <Pressable
              onPress={() => run(cancel)}
              style={({ pressed }) => [
                styles.cancel,
                { backgroundColor: pressed ? colors.border : colors.surfaceAlt },
              ]}
              accessibilityRole="button"
            >
              <Text style={[styles.itemText, styles.cancelText, { color: colors.textPrimary }]}>{cancel.text}</Text>
            </Pressable>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingTop: 12,
    paddingHorizontal: 12,
    maxHeight: '80%',
  },
  title: {
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 4,
  },
  message: {
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 8,
  },
  list: {
    flexGrow: 0,
  },
  item: {
    paddingVertical: 15,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  itemText: {
    fontSize: 17,
    textAlign: 'center',
  },
  cancel: {
    marginTop: 8,
    paddingVertical: 14,
    borderRadius: 12,
  },
  cancelText: {
    fontWeight: '600',
  },
});

