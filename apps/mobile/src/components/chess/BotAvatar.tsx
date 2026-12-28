import React from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Bot } from './bots';

export default function BotAvatar({ bot, size = 44 }: { bot: Bot; size?: number }) {
  return (
    <View
      accessibilityLabel={`${bot.name} avatar`}
      style={{ width: size, height: size, borderRadius: Math.max(4, size * 0.12), backgroundColor: bot.color, alignItems: 'center', justifyContent: 'center' }}
    >
      <Ionicons name={bot.icon as any} size={size * 0.58} color="rgba(255,255,255,0.95)" />
    </View>
  );
}
