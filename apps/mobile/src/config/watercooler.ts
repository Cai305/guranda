// Watercooler live types — the 8 things a host can go live with. They sit on
// top of the existing live categories (liveCategories.ts): every type maps to
// the category whose backend tools it uses, and nothing is removed — Business,
// Sports, Food, Ride, Career and Dating stay reachable under "More kinds".

export type WcType = 'chat' | 'qa' | 'panel' | 'class' | 'shop' | 'music' | 'audio' | 'game';

export interface WcTypeDef {
  id: WcType;
  name: string;
  blurb: string;
  icon: string; // Ionicons
  tint: string;
  categoryId: string; // existing live category this runs on
  /** What a viewer can send the host in this live (wc-signal kind). */
  viewerAction?: { kind: string; label: string; placeholder: string; sent: string };
  /** Title of the host/moderator queue built from those signals. */
  queueTitle: string;
  queueEmpty: string;
  /** What the host does with the first thing in the queue. */
  primaryAct: string;
  /** State key the host sets when acting on a queue item. */
  stateKey: string;
  stateLabel: string;
  landscape?: boolean;
}

export const WC_TYPES: WcTypeDef[] = [
  {
    id: 'chat', name: 'Just chatting', blurb: 'Talk with whoever turns up', icon: 'chatbubbles', tint: '#cbbfff',
    categoryId: 'conversation',
    viewerAction: { kind: 'question', label: 'Ask something', placeholder: 'What do you want to ask?', sent: 'Sent to the host' },
    queueTitle: 'Questions', queueEmpty: 'No questions yet', primaryAct: 'Answer live', stateKey: 'answering', stateLabel: 'Answering',
  },
  {
    id: 'qa', name: 'Q&A session', blurb: 'Answer questions one at a time', icon: 'help-circle', tint: '#8f7bff',
    categoryId: 'social',
    viewerAction: { kind: 'question', label: 'Ask a question', placeholder: 'Type your question', sent: 'Your question is in the queue' },
    queueTitle: 'Questions', queueEmpty: 'No questions yet', primaryAct: 'Answer live', stateKey: 'answering', stateLabel: 'Answering now',
  },
  {
    id: 'panel', name: 'Panel or interview', blurb: 'Bring guests on screen with you', icon: 'people', tint: '#4fd1a5',
    categoryId: 'social',
    viewerAction: { kind: 'question', label: 'Send a question', placeholder: 'Question for the panel', sent: 'Sent to the host' },
    queueTitle: 'Audience questions', queueEmpty: 'No questions yet', primaryAct: 'Put to the panel', stateKey: 'answering', stateLabel: 'On the table',
  },
  {
    id: 'class', name: 'Class', blurb: 'Teach with slides and hands up', icon: 'school', tint: '#9ec1ff',
    categoryId: 'education',
    viewerAction: { kind: 'hand', label: 'Put my hand up', placeholder: 'Anything you want to ask? (optional)', sent: 'Your hand is up' },
    queueTitle: 'Hands up', queueEmpty: 'No hands up right now', primaryAct: 'Call on', stateKey: 'speaker', stateLabel: 'Speaking',
  },
  {
    id: 'shop', name: 'Shop', blurb: 'Show products and take orders', icon: 'bag-handle', tint: '#ffb48f',
    categoryId: 'shopping',
    viewerAction: { kind: 'ask_item', label: 'Ask about this', placeholder: 'Size, colour, delivery…', sent: 'Sent to the seller' },
    queueTitle: 'Buyer questions', queueEmpty: 'No questions yet', primaryAct: 'Reply live', stateKey: 'answering', stateLabel: 'Replying to',
  },
  {
    id: 'music', name: 'Music', blurb: 'Play a set and take requests', icon: 'musical-notes', tint: '#ffb020',
    categoryId: 'entertainment',
    viewerAction: { kind: 'song_request', label: 'Request a song', placeholder: 'Song or artist', sent: 'Request sent' },
    queueTitle: 'Song requests', queueEmpty: 'No requests yet', primaryAct: 'Play next', stateKey: 'nowPlaying', stateLabel: 'Now playing',
  },
  {
    id: 'audio', name: 'Audio room', blurb: 'Voice only, hands up to speak', icon: 'mic', tint: '#bfb2ff',
    categoryId: 'conversation',
    viewerAction: { kind: 'hand', label: 'Ask to speak', placeholder: 'What do you want to say? (optional)', sent: 'Your hand is up' },
    queueTitle: 'Hands up', queueEmpty: 'No hands up', primaryAct: 'Bring up', stateKey: 'speaker', stateLabel: 'Speaking',
  },
  {
    id: 'game', name: 'Gaming', blurb: 'Stream your game, landscape', icon: 'game-controller', tint: '#b8f34a',
    categoryId: 'gaming', landscape: true,
    viewerAction: { kind: 'cheer', label: 'Send a cheer', placeholder: 'Say something to the streamer', sent: 'Sent' },
    queueTitle: 'Messages', queueEmpty: 'Nothing yet', primaryAct: 'Shout out', stateKey: 'shoutout', stateLabel: 'Shout-out',
  },
];

export const WC_TYPE_BY_ID: Record<string, WcTypeDef> = Object.fromEntries(WC_TYPES.map((t) => [t.id, t]));
export const getWcType = (id?: string | null) => (id ? WC_TYPE_BY_ID[id] : undefined);

// Platform colours, in the order the design lists them (colorIdx).
export const PLATFORM_COLORS = [
  { name: 'Amber', hex: '#ffb020', ink: '#2a1a00' },
  { name: 'Violet', hex: '#8f7bff', ink: '#1a1040' },
  { name: 'Green', hex: '#4fd1a5', ink: '#04281d' },
  { name: 'Peach', hex: '#ffb48f', ink: '#3a1500' },
  { name: 'Sky', hex: '#8fd3ff', ink: '#06283d' },
  { name: 'Lime', hex: '#b8f34a', ink: '#1d2a00' },
];

export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Half-hour slot (0–47) to "18:30". */
export function slotLabel(t: number): string {
  const h = Math.floor(t / 2);
  return `${String(h).padStart(2, '0')}:${t % 2 ? '30' : '00'}`;
}

export const WHO_CAN_WATCH = [
  { id: 'EVERYONE', label: 'Everyone', hint: 'Anyone on Guranda can watch' },
  { id: 'FOLLOWERS', label: 'Followers', hint: 'Only people who follow you' },
  { id: 'INVITED', label: 'Invited only', hint: 'Only people you invite' },
];
