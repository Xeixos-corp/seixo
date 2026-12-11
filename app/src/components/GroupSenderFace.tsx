import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useVisibleProfile } from '../store/peerProfilesStore';
import { avatarColorFor, initialsFor } from '../theme/avatarColors';

type Props = {
  userId: string;
  /** Their name on this phone, if any; otherwise the start of their id. */
  name: string | null;
  dark: boolean;
  onPress: () => void;
  accessibilityLabel: string;
};

export const GROUP_FACE_SIZE = 28;

/**
 * Who wrote a message in a group, beside the last of their run of messages,
 * as the conversation list shows people: their profile photo where they
 * share one with this phone (sent only in a one-to-one conversation, by
 * their choice, 1.21.0), otherwise their colour and initials. Nothing new
 * reaches anyone: a member who never shared a photo with this phone shows
 * no photo here either.
 */
export function GroupSenderFace({ userId, name, dark, onPress, accessibilityLabel }: Props) {
  const profile = useVisibleProfile(userId);
  const colors = avatarColorFor(userId, dark);
  const label = name ?? profile?.name ?? userId.slice(0, 8);
  return (
    <Pressable onPress={onPress} hitSlop={6} accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
      <View style={[styles.face, { backgroundColor: colors.background }]}>
        {profile?.photoBase64 ? (
          <Image source={{ uri: `data:image/jpeg;base64,${profile.photoBase64}` }} style={styles.photo} />
        ) : (
          <Text style={[styles.initials, { color: colors.foreground }]}>
            {initialsFor(label, Boolean(name ?? profile?.name))}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  face: {
    width: GROUP_FACE_SIZE,
    height: GROUP_FACE_SIZE,
    borderRadius: GROUP_FACE_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  photo: { width: GROUP_FACE_SIZE, height: GROUP_FACE_SIZE },
  initials: { fontSize: 11, fontWeight: '600' },
});
