// Makes any picture (a screenshot, a poster) your profile picture: fitted
// whole inside the circle, or filling it, then confirmed.
import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, Image, TouchableOpacity, ActivityIndicator, Alert, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import ViewShot from 'react-native-view-shot';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { fetchApi, uploadImage } from '../utils/api';
import { captureView } from '../screens/editor/captureView';
import { toast } from './Toast';

export default function ProfilePictureSheet({ imageUri, onClose }: { imageUri: string | null; onClose: () => void }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const { refreshProfile } = useAuth();
  const { width } = useWindowDimensions();
  const side = Math.min(width - 64, 300);
  const [shape, setShape] = useState({ w: 1, h: 1 });
  const [fill, setFill] = useState(false);
  const [busy, setBusy] = useState(false);
  const shot = useRef<any>(null);
  const content = useRef<View>(null);

  useEffect(() => {
    if (imageUri) Image.getSize(imageUri, (w, h) => setShape({ w, h }), () => {});
  }, [imageUri]);

  if (!imageUri) return null;

  // The largest rectangle of this shape that fits inside the circle.
  const diagonal = Math.hypot(shape.w, shape.h);
  const inner = fill
    ? { width: side, height: side }
    : { width: (side * shape.w) / diagonal, height: (side * shape.h) / diagonal };

  const use = async () => {
    setBusy(true);
    try {
      const square = await captureView(shot, content);
      if (!square) throw new Error('Please try again.');
      const res = await fetchApi('/users/profile', { method: 'POST', body: JSON.stringify({ avatarUrl: await uploadImage(square) }) });
      if (!res.ok) throw new Error('Could not save your profile picture.');
      await refreshProfile();
      toast.success('Profile picture updated');
      onClose();
    } catch (e: any) {
      Alert.alert("Couldn't set your picture", e?.message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const button = (label: string, onPress: () => void, primary = false) => (
    <TouchableOpacity onPress={onPress} disabled={busy} accessibilityRole="button" style={{ alignSelf: 'stretch', alignItems: 'center', padding: 13, borderRadius: 14, backgroundColor: primary ? COLORS.primary : COLORS.surfaceElevated }}>
      {primary && busy ? <ActivityIndicator size="small" color="#FFF" /> : <Text style={{ color: primary ? '#FFF' : COLORS.text, fontWeight: '700' }}>{label}</Text>}
    </TouchableOpacity>
  );

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        <View style={{ backgroundColor: COLORS.background, borderRadius: 20, padding: 20, gap: 12, alignItems: 'center', maxWidth: '100%' }}>
          <Text style={{ color: COLORS.text, fontSize: 17, fontWeight: '700' }}>Use as profile picture</Text>
          <View style={{ width: side, height: side, overflow: 'hidden' }}>
            <ViewShot ref={shot} options={{ format: 'png', quality: 1, result: 'tmpfile' }}>
              <View ref={content} collapsable={false} style={{ width: side, height: side }}>
                <LinearGradient colors={['#4C1D95', '#DB2777']} style={{ width: side, height: side, alignItems: 'center', justifyContent: 'center' }}>
                  <Image source={{ uri: imageUri }} style={inner} resizeMode={fill ? 'cover' : 'contain'} />
                </LinearGradient>
              </View>
            </ViewShot>
            {/* Shows what the circle keeps. Outside the captured view. */}
            <View
              pointerEvents="none"
              style={{ position: 'absolute', width: side * 2, height: side * 2, left: -side / 2, top: -side / 2, borderRadius: side, borderWidth: side / 2, borderColor: 'rgba(0,0,0,0.6)' }}
            />
          </View>
          <TouchableOpacity onPress={() => setFill((f) => !f)} disabled={busy} accessibilityRole="button">
            <Text style={{ color: COLORS.primary, fontWeight: '600' }}>{fill ? 'Show the whole picture' : 'Fill the circle'}</Text>
          </TouchableOpacity>
          {button('Set as my picture', use, true)}
          {button('Cancel', onClose)}
        </View>
      </View>
    </Modal>
  );
}
