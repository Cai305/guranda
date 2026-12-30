/** What a notification says for a card, which is stored as tagged JSON. */
export function cardNotificationText(content: string): string | null {
  if (!content.startsWith('{') || !content.includes('"__')) return null;
  try {
    const card = JSON.parse(content);
    if (card.__pollCard) return `📊 Poll: ${card.question}`;
    if (card.__electionCard) return `🗳️ Election: ${card.title}`;
    if (card.__eventCard) return '📅 Shared an event';
    return 'Shared a card';
  } catch {
    return null;
  }
}
