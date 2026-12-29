import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import ChatScreen from './ChatScreen';
import ChatPinGate from '../components/chat/ChatPinGate';
import ChatPrivacySheet from '../components/chat/ChatPrivacySheet';
import { syncChatPrivacy, useChatPrivacy } from '../utils/chatLock';

// A chat room that asks for the PIN first when this person has locked or hidden
// it. The conversation is not mounted until then, and is dropped on relocking.
export default function ProtectedChatRoom(props: any) {
  const { navigation, route } = props;
  const { roomId, roomName } = route.params;
  const { theme } = useTheme();
  const { COLORS, SPACING, TYPOGRAPHY } = theme;
  const { user } = useAuth();
  const { protectedIds, unlock } = useChatPrivacy();
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    if (user?.userId) void syncChatPrivacy(user.userId);
  }, [user?.userId, roomId]);

  const locked = protectedIds.includes(roomId) && !unlock && !choosing;

  if (locked) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.background }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: SPACING.md }}>
          <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={10} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={24} color={COLORS.text} />
          </TouchableOpacity>
          <Text style={[TYPOGRAPHY.h3, { color: COLORS.text }]}>Locked chat</Text>
        </View>
        <ChatPinGate reason="This chat is locked." onDone={() => {}} />
      </SafeAreaView>
    );
  }

  return (
    <>
      <ChatScreen {...props} onPrivacy={() => setChoosing(true)} />
      <ChatPrivacySheet
        chat={choosing ? { id: roomId, name: roomName } : null}
        onClose={(changed) => {
          setChoosing(false);
          // Locked or hidden from inside: leave, so it is not left open.
          if (changed) navigation.goBack();
        }}
      />
    </>
  );
}
