import { ActionSheetIOS, Platform } from 'react-native';
import { showMenu } from './MenuSheet';

export type SheetItem = { label: string; run: () => void; destructive?: boolean };

/**
 * A menu: the system's action sheet on iOS, the app's own sheet on Android
 * (MenuSheet.tsx), since React Native has no action sheet there.
 */
export function showActionSheet(items: SheetItem[], cancelLabel: string, title?: string): void {
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title,
        options: [...items.map((item) => item.label), cancelLabel],
        cancelButtonIndex: items.length,
        destructiveButtonIndex: items.findIndex((item) => item.destructive),
      },
      (index) => items[index]?.run(),
    );
    return;
  }
  showMenu(title, undefined, [
    ...items.map((item) => ({
      text: item.label,
      style: item.destructive ? ('destructive' as const) : ('default' as const),
      onPress: item.run,
    })),
    { text: cancelLabel, style: 'cancel' as const },
  ]);
}
