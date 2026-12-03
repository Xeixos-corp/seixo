import React from 'react';
import { Image, Modal, Pressable, StyleSheet, Text, useWindowDimensions } from 'react-native';

type Props = {
  /** The photo to show, base64 JPEG; nothing is shown while undefined. */
  photoBase64?: string;
  name?: string;
  onClose: () => void;
};

/**
 * A profile photo opened large (Bruno, 2026-12-03), round as everywhere
 * else, with the name under it. A tap anywhere closes it. Nothing is saved
 * or shared from here: it is only a bigger look at what is already shown.
 */
export function ProfilePhotoViewer({ photoBase64, name, onClose }: Props) {
  const window = useWindowDimensions();
  const side = Math.min(window.width - 48, 360);
  return (
    <Modal visible={Boolean(photoBase64)} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel={name}>
        {photoBase64 ? (
          <Image
            source={{ uri: `data:image/jpeg;base64,${photoBase64}` }}
            style={{ width: side, height: side, borderRadius: side / 2 }}
            accessibilityIgnoresInvertColors
          />
        ) : null}
        {name ? (
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
        ) : null}
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.88)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    paddingHorizontal: 24,
  },
  name: { color: '#FFFFFF', fontSize: 20, fontWeight: '600' },
});
