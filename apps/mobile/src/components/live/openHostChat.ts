/** Opens the direct chat with a live host, once the server has made it. */
export function openHostChat(navigation: any, chat: { id: string }, host?: { id: string; name: string }) {
  navigation.navigate('ChatRoom', {
    roomId: chat.id,
    roomName: host?.name || 'Host',
    roomType: 'DIRECT',
    targetUserId: host?.id,
  });
}
