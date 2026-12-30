// A view-limited message in the thread (locked until opened), and the screen
// that shows it once. Nothing here is saved, shared or cached.
import React from 'react';
import { View, Text, Modal, TouchableOpacity, ActivityIndicator, ScrollView, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { VideoView, useVideoPlayer } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import VoiceMessageBubble from '../VoiceMessageBubble';

const KIND = { text: 'message', photo: 'photo', video: 'video', voice: 'voice message', file: 'file' } as const;

export interface Secret {
  kind: keyof typeof KIND;
  maxViews: number;
  viewsUsed: number;
  openedBy: number;
}

export interface Opened {
  kind: keyof typeof KIND;
  content: string;
  mediaUrl?: string;
  viewsLeft: number;
}

export function SecretContent({ secret, mine, color, busy }: { secret: Secret; mine: boolean; color: string; busy?: boolean }) {
  const once = secret.maxViews === 1;
  const left = secret.maxViews - secret.viewsUsed;
  const title = `${once ? 'View once' : `${secret.maxViews} views`} ${KIND[secret.kind]}`;
  const status = mine
    ? secret.openedBy ? 'Opened' : 'Not opened yet'
    : left > 0 ? (once ? 'Tap to open' : `Tap to open · ${left} left`) : 'Opened';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 170 }}>
      {busy ? (
        <ActivityIndicator size="small" color={color} />
      ) : (
        <Ionicons name={!mine && left <= 0 ? 'eye-off-outline' : 'lock-closed'} size={22} color={color} />
      )}
      <View style={{ flexShrink: 1 }}>
        <Text style={{ color, fontWeight: '700', fontSize: 14 }}>{title}</Text>
        <Text style={{ color, opacity: 0.75, fontSize: 12, marginTop: 2 }}>{status}</Text>
      </View>
    </View>
  );
}

function SecretVideo({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => { p.play(); });
  return <VideoView style={{ width: '100%', flex: 1 }} player={player} nativeControls contentFit="contain" />;
}

export function SecretViewer({ opened, onClose }: { opened: Opened | null; onClose: () => void }) {
  if (!opened) return null;
  let file: { name?: string; url?: string } | null = null;
  if (opened.kind === 'file') {
    try { file = JSON.parse(opened.content); } catch {}
  }
  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#000' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', padding: 14, gap: 12 }}>
          <TouchableOpacity onPress={onClose} accessibilityLabel="Close">
            <Ionicons name="close" size={26} color="#FFF" />
          </TouchableOpacity>
          <Text style={{ flex: 1, color: '#FFF', fontSize: 13, opacity: 0.8 }}>
            {opened.viewsLeft > 0 ? `${opened.viewsLeft} more view${opened.viewsLeft === 1 ? '' : 's'}` : "You won't be able to open this again"}
          </Text>
        </View>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 12 }}>
          {opened.kind === 'photo' && !!opened.mediaUrl && (
            <Image source={{ uri: opened.mediaUrl }} cachePolicy="none" contentFit="contain" style={{ width: '100%', flex: 1 }} />
          )}
          {opened.kind === 'video' && !!opened.mediaUrl && <SecretVideo uri={opened.mediaUrl} />}
          {opened.kind === 'voice' && !!opened.mediaUrl && <VoiceMessageBubble uri={opened.mediaUrl} mine />}
          {!!file && (
            <TouchableOpacity onPress={() => file?.url && Linking.openURL(file.url)} style={{ alignItems: 'center', gap: 10 }} accessibilityRole="button">
              <Ionicons name="document-text-outline" size={48} color="#FFF" />
              <Text style={{ color: '#FFF', fontSize: 16 }}>{file.name}</Text>
              <Text style={{ color: '#A78BFA', fontWeight: '700' }}>Open file</Text>
            </TouchableOpacity>
          )}
          {opened.kind !== 'file' && !!opened.content && (
            <ScrollView style={{ flexGrow: 0, maxHeight: '60%' }} contentContainerStyle={{ padding: 8 }}>
              <Text selectable={false} style={{ color: '#FFF', fontSize: 20, lineHeight: 29, textAlign: 'center' }}>{opened.content}</Text>
            </ScrollView>
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
}
