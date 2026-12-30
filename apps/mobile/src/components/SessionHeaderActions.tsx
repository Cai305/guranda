// Consistent Minimize + Exit pair for game/Live/mini-app screen headers. Both
// go to the Home tab, closing this screen and anything under it.
import React from 'react';
import { View, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { useActiveSession, ActiveSession } from '../context/ActiveSessionContext';

interface Props {
  navigation: any;
  session: ActiveSession;
}

export default function SessionHeaderActions({ navigation, session }: Props) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const { minimize } = useActiveSession();

  const goHome = () => navigation.navigate('Main', { screen: 'Home' });

  const onMinimize = () => {
    minimize(session);
    goHome();
  };

  const styles = useThemedStyles(({ COLORS, RADIUS }) => ({
    row: { flexDirection: 'row', gap: 8 },
    btn: {
      width: 36, height: 36, borderRadius: RADIUS.pill,
      backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder,
      justifyContent: 'center', alignItems: 'center',
    },
  }));

  return (
    <View style={styles.row}>
      <TouchableOpacity style={styles.btn} onPress={onMinimize} accessibilityLabel="Minimize">
        <Ionicons name="chevron-down" size={20} color={COLORS.text} />
      </TouchableOpacity>
      <TouchableOpacity style={styles.btn} onPress={goHome} accessibilityLabel="Exit">
        <Ionicons name="close" size={20} color={COLORS.text} />
      </TouchableOpacity>
    </View>
  );
}
