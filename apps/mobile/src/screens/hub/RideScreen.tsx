import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { useRidePalette } from './ride/rideUi';
import RiderView from './ride/RiderView';
import DriverView from './ride/DriverView';
import { getJson } from './ride/useRiderTrip';
import { rideLink } from './ride/rideLinks';
import SessionHeaderActions from '../../components/SessionHeaderActions';

export default function RideScreen({ navigation, route }: any) {
  const { theme } = useTheme();
  const { GRADIENTS } = theme;
  const palette = useRidePalette();
  const [mode, setMode] = useState<'rider' | 'driver'>('rider');
  const insets = useSafeAreaInsets();
  const styles = useThemedStyles(({ COLORS, RADIUS }) => ({
    container: {
      flex: 1,
      backgroundColor: COLORS.background,
    },
    floatingHeader: {
      position: 'absolute',
      left: 15,
      right: 15,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      zIndex: 10, // Ensure it sits on top of maps
    },
    sessionBack: {
      borderRadius: RADIUS.pill,
      padding: 4,
      boxShadow: '0px 3px 10px rgba(0,0,0,0.25)',
    },
    toggleContainer: {
      flexDirection: 'row',
      boxShadow: '0px 3px 10px rgba(0,0,0,0.25)',
      borderRadius: RADIUS.pill,
      padding: 4,
    },
    toggleBtn: {
      paddingVertical: 8,
      paddingHorizontal: 20,
      borderRadius: RADIUS.pill,
    },
    toggleText: {
      color: COLORS.textMuted,
      fontWeight: '600',
      fontSize: 14,
    },
  }));

  // A chat or notification can open this screen with a trip partly filled in.
  const link = rideLink(route?.params?.at);
  useEffect(() => { if (link?.at) setMode('rider'); }, [link?.at]);

  // Someone part-way through a driving trip lands back on it.
  useEffect(() => {
    if (link?.at) return;
    getJson('/ride/driver/active-ride').then((trip) => { if (trip) setMode('driver'); }).catch(() => {});
  }, []);

  return (
    <View style={styles.container}>
      {/* Full Screen View for Rider or Driver */}
      <View style={StyleSheet.absoluteFill}>
        {mode === 'rider' ? (
          <RiderView navigation={navigation} link={link} />
        ) : (
          <DriverView navigation={navigation} />
        )}
      </View>

      {/* Floating UI Overlay */}
      <View style={[styles.floatingHeader, { top: Math.max(insets.top, 20) }]}>
        <View style={[styles.sessionBack, { backgroundColor: palette.paper }]}>
        <SessionHeaderActions
          navigation={navigation}
          session={{
            id: 'ride',
            label: 'Ride',
            icon: 'car',
            gradient: GRADIENTS.emerald,
            route: { name: 'Main', params: { screen: 'Life', params: { screen: 'Ride' } } },
          }}
        />
        </View>

        <View style={[styles.toggleContainer, { backgroundColor: palette.paper }]}>
          {(['rider', 'driver'] as const).map((id) => (
            <TouchableOpacity
              key={id}
              style={[styles.toggleBtn, mode === id && { backgroundColor: palette.ink }]}
              onPress={() => setMode(id)}
              accessibilityRole="button"
              accessibilityLabel={id === 'rider' ? 'Rider' : 'Driver'}
            >
              <Text style={[styles.toggleText, mode === id && { color: palette.paper, fontWeight: 'bold' }]}>
                {id === 'rider' ? 'Ride' : 'Drive'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Balances the row so the toggle sits in the middle */}
        <View style={{ width: 80 }} />
      </View>
    </View>
  );
}

