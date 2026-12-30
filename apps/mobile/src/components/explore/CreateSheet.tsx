import React from 'react';
import { Modal, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { useTheme } from '../../context/ThemeContext';

interface Props {
  visible: boolean;
  onClose: () => void;
  navigation: any;
  /** Show the list of challenges to enter. */
  onChallenge: () => void;
}

/** Everything that can be made from Explore, in one menu. */
export default function CreateSheet({ visible, onClose, navigation, onChallenge }: Props) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const styles = useThemedStyles(({ COLORS, TYPOGRAPHY }) => ({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
    card: { backgroundColor: COLORS.surfaceElevated, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 8, paddingBottom: 36 },
    handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: COLORS.border, alignSelf: 'center', marginVertical: 10 },
    title: { ...TYPOGRAPHY.h3, paddingHorizontal: 20, paddingBottom: 10, marginBottom: 6, borderBottomWidth: 1, borderBottomColor: COLORS.border },
    row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 13 },
    icon: { width: 42, height: 42, borderRadius: 21, justifyContent: 'center', alignItems: 'center' },
    label: { ...TYPOGRAPHY.body1, fontWeight: '700' },
    hint: { color: COLORS.textMuted, fontSize: 12, marginTop: 2 },
  }));

  const options = [
    { icon: 'create-outline', color: '#6366F1', label: 'Post', hint: 'Text, photos or a short video', onPress: () => navigation.navigate('CreatePost') },
    { icon: 'play-circle-outline', color: '#EF4444', label: 'Long Video', hint: 'Upload to Discovery — over 45 seconds', onPress: () => navigation.navigate('VideoUpload') },
    { icon: 'sparkles-outline', color: '#EC4899', label: 'Trend / Story', hint: '24-hour story, tag it to a trend', onPress: () => navigation.navigate('CreateStory', { mode: 'trend' }) },
    { icon: 'mic-outline', color: '#8B5CF6', label: 'Sync', hint: 'Pick a song and perform to it', onPress: () => navigation.navigate('CreateLipSync') },
    { icon: 'videocam-outline', color: '#EC4899', label: 'Create', hint: 'Record or edit a video with music, text & effects', onPress: () => navigation.navigate('CreateHub') },
    { icon: 'radio-outline', color: '#F43F5E', label: 'Go Live', hint: 'Start a live stream right now', onPress: () => navigation.navigate('GoLive') },
    { icon: 'trophy-outline', color: '#F59E0B', label: 'Enter a Challenge', hint: 'Pick a challenge to submit an entry', onPress: onChallenge },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose}>
        <TouchableOpacity activeOpacity={1} style={styles.card} onPress={() => {}}>
          <View style={styles.handle} />
          <Text style={styles.title}>Create</Text>
          {options.map((opt) => (
            <TouchableOpacity key={opt.label} style={styles.row} activeOpacity={0.7} onPress={() => { onClose(); opt.onPress(); }}>
              <View style={[styles.icon, { backgroundColor: `${opt.color}22` }]}>
                <Ionicons name={opt.icon as any} size={22} color={opt.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>{opt.label}</Text>
                <Text style={styles.hint}>{opt.hint}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          ))}
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}
