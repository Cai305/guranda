import type { LudoMode, LudoVariant } from './ludoRules';
export * from './ludoRules';
export * from './morabarabaRules';
export * from './turboRacingRules';
export * from './fiveCardsRules';
export * from './cassinoRules';

export interface UserProfile {
  id: string;
  userId: string;
  displayName?: string;
  avatarUrl?: string;
  bio?: string;
  statusMessage?: string;
}

export interface RegisterUserDto {
  username: string;
  phoneNumber?: string;
  passwordHash: string;
  isSelfCustodial: boolean;
  firstName: string;
  lastName: string;
  occupation: string;
}

export interface AuthResponse {
  user: UserProfile;
  token: string;
}

export interface WalletBalance {
  amount: number;
  currency: string;
}

// Denormalized snapshot of the message a reply points at — embedded directly
// on the replying message so the client can render the quoted snippet
// without a second fetch.
export interface ChatMessageReplyPreview {
  id: string;
  senderId: string;
  senderName: string;
  content: string;
  mediaUrl?: string;
}

export interface ChatMessageDto {
  id?: string;
  chatId: string;
  senderId: string;
  // Set only when this message was sent by a relationship-partner delegate
  // "as" senderId — see chat.service.ts resolveSender. Only ever present
  // for the owner/delegate pair themselves; stripped server-side for
  // anyone else reading the chat.
  actualSenderId?: string;
  content: string;
  mediaUrl?: string;
  isAiGenerated?: boolean;
  isForwarded?: boolean;
  replyToId?: string;
  replyTo?: ChatMessageReplyPreview;
  createdAt?: Date;
  editedAt?: Date;
  deletedAt?: Date;
  pinnedAt?: Date;
  // Sent with a new message to make it disappear: after so many views by each
  // recipient, or after so many seconds.
  selfDestruct?: { views?: number; seconds?: number };
  // Set by the sender's device and echoed back, to match its instant bubble.
  clientId?: string;
  maxViews?: number;
  expiresAt?: Date;
  // The content has been wiped.
  destroyed?: boolean;
  // Present instead of the content on a view-limited message.
  secret?: {
    kind: 'text' | 'photo' | 'video' | 'voice' | 'file';
    maxViews: number;
    viewsUsed: number;
    openedBy: number;
  };
}

// Guranda's custom hand-drawn emoji set ("Vemoji"), rendered as SVGs on
// device (see apps/mobile/src/components/live/CustomEmoji.tsx). A chat
// message carrying one is just its content string encoded with this prefix
// — no schema change needed, and it round-trips through the same
// ChatMessageDto.content field as regular text.
export type VemojiType = 'laugh' | 'cry' | 'fire' | 'clap' | 'love' | 'shocked' | 'blush' | 'inlove'
  | 'wink' | 'angry' | 'cool' | 'kiss' | 'sleepy' | 'party';

export interface VemojiDef {
  type: VemojiType;
  label: string;
  // Unicode fallback shown wherever the SVG can't render, e.g. push notification text.
  fallbackEmoji: string;
}

export const VEMOJI_CATALOG: VemojiDef[] = [
  { type: 'laugh', label: 'Haha', fallbackEmoji: '😂' },
  { type: 'cry', label: 'Crying', fallbackEmoji: '😢' },
  { type: 'fire', label: 'Fire', fallbackEmoji: '🔥' },
  { type: 'clap', label: 'Clap', fallbackEmoji: '👏' },
  { type: 'love', label: 'Love', fallbackEmoji: '❤️' },
  { type: 'shocked', label: 'Wow', fallbackEmoji: '😲' },
  { type: 'blush', label: 'Blush', fallbackEmoji: '😊' },
  { type: 'inlove', label: 'In love', fallbackEmoji: '😍' },
  { type: 'wink', label: 'Wink', fallbackEmoji: '😉' },
  { type: 'angry', label: 'Angry', fallbackEmoji: '😠' },
  { type: 'cool', label: 'Cool', fallbackEmoji: '😎' },
  { type: 'kiss', label: 'Kiss', fallbackEmoji: '😘' },
  { type: 'sleepy', label: 'Sleepy', fallbackEmoji: '😴' },
  { type: 'party', label: 'Party', fallbackEmoji: '🥳' },
];

const VEMOJI_PREFIX = 'vemoji:';

export function encodeVemojiMessage(type: VemojiType): string {
  return `${VEMOJI_PREFIX}${type}`;
}

/** Returns the Vemoji type if `content` encodes one, otherwise null. */
export function parseVemojiMessage(content: string | null | undefined): VemojiType | null {
  if (!content || !content.startsWith(VEMOJI_PREFIX)) return null;
  const type = content.slice(VEMOJI_PREFIX.length);
  return (VEMOJI_CATALOG.some(v => v.type === type) ? type : null) as VemojiType | null;
}

export type UserStatus = 'online' | 'away' | 'busy' | 'offline';

export interface PresenceEvent {
  userId: string;
  status: UserStatus;
  // What this user is doing right now (e.g. "Watching a live stream",
  // "Viewing a story") — only ever present when the user has opted into
  // sharing live activity (User.shareLiveActivity); otherwise omitted so
  // 'busy' just reads as generic "Busy" to everyone else.
  activityLabel?: string | null;
}

// Post/comment author shape — a UserProfile plus the fields only exposed on
// this narrower, public-safe select (see AUTHOR_SELECT in posts.service.ts).
export interface PostAuthor extends UserProfile {
  username?: string;
  verified?: boolean;
  // Only ever set on feed responses — a per-viewer computed flag, not stored.
  isFollowedByMe?: boolean;
}

export interface PostMediaDto {
  id?: string;
  url: string;
  type: 'IMAGE' | 'VIDEO';
  position?: number;
  // First-frame poster for VIDEO items, generated client-side at upload
  // time. Always undefined/null for IMAGE items.
  thumbnailUrl?: string | null;
}

export interface PostDto {
  id: string;
  authorId: string;
  author?: PostAuthor;
  content: string;
  media?: PostMediaDto[];
  likes?: { id: string, userId: string }[];
  comments?: CommentDto[];
  reposts?: { id: string, userId: string }[];
  // Private — never a full list of who bookmarked, just the viewer's own state.
  isBookmarkedByMe?: boolean;
  // Impression count — see PostsService.recordView. Not a unique-viewer count.
  views?: number;
  createdAt: Date;
}

// ============================================================
// Opportunities Carousel — business Campaigns and community Challenges
// (surfaced as "missions") aggregated into one card feed. See
// apps/api/src/opportunities/opportunities.service.ts.
// ============================================================

export type CampaignType = 'BUSINESS' | 'MINI_APP_LAUNCH' | 'PLATFORM_UPDATE' | 'CREATOR_PROMO' | 'REVIEWER_RECOMMENDATION';
export type CampaignStatus = 'PENDING' | 'ACTIVE' | 'REJECTED' | 'ENDED';

export interface CampaignActionRoute {
  name: string;
  params?: Record<string, unknown>;
}

export interface CampaignDto {
  id: string;
  type: CampaignType;
  status: CampaignStatus;
  title: string;
  description: string;
  goal: string;
  rewardLabel: string;
  estimatedMinutes?: number | null;
  actionLabel: string;
  actionRoute: CampaignActionRoute;
  coverImageUrl?: string | null;
  budget: number;
  targetMinReputationLevel?: string | null;
  targetCategories: string[];
  createdByUserId: string;
  createdByBusinessId?: string | null;
  // Phase 7 — Franchise tenancy. Null = the existing global/business-wide
  // campaign (unchanged). Set = scoped to ONE franchise-location Username —
  // franchiseUsername carries its label for the "KFC Makhado" vs "KFC"
  // distinction shown on cards/detail.
  franchiseUsernameId?: string | null;
  franchiseUsername?: { id: string; label: string } | null;
  startAt: Date;
  endAt: Date;
  impressions: number;
  clicks: number;
  completions: number;
  createdAt: Date;
}

// ============================================================
// Franchise tenancy (Phase 7) — a verified Business can own a root brand
// Username plus N franchise-location Usernames beneath it, each with its
// own scoped staff roster. See apps/api/src/franchises/franchises.service.ts.
// ============================================================

export type FranchiseStaffRole = 'MANAGER' | 'STAFF';

export interface FranchiseStaffDto {
  id: string;
  franchiseUsernameId: string;
  userId: string;
  role: FranchiseStaffRole;
  invitedByUserId: string;
  createdAt: Date;
  revokedAt?: Date | null;
  user?: { id: string; username: string; profile?: { displayName?: string | null; avatarUrl?: string | null } | null };
}

// A single Username row, seen through the franchise lens — carries the
// franchise-specific fields alongside the fields every Username already has.
export interface FranchiseUsernameDto {
  id: string;
  label: string;
  ownerId: string;
  parentUsernameId?: string | null;
  businessId?: string | null;
  isActive: boolean;
  createdAt: Date;
  staffRoster?: FranchiseStaffDto[];
}

export interface FranchiseHierarchyDto {
  parent: FranchiseUsernameDto | null;
  children: FranchiseUsernameDto[];
}

// Unified card shape the mobile OpportunitiesCarousel renders — one entry
// per business Campaign OR community Challenge ("mission"). `origin` is the
// discriminant driving mobile-side tone/badge/copy; the two never read as
// the same thing even though they share this one DTO shape.
export interface OpportunityCardDto {
  id: string;
  origin: 'campaign' | 'mission';
  // Campaign.type for campaigns, Challenge.category for missions.
  type: string;
  title: string;
  subtitle: string;
  rewardLabel: string;
  estimatedMinutes?: number | null;
  actionLabel: string;
  actionRoute: CampaignActionRoute;
  coverImageUrl?: string | null;
  sponsorLabel?: string | null;
  // Phase 7 — Franchise tenancy. Set only for a franchise-location-scoped
  // Campaign (e.g. "KFC Makhado") — null/undefined for the parent brand's
  // own global campaign, so the mobile card can badge the two distinctly.
  franchiseLabel?: string | null;
}

export interface FollowStatsDto {
  followerCount: number;
  followingCount: number;
  isFollowedByMe: boolean;
}

export interface CommentDto {
  id: string;
  postId: string;
  authorId: string;
  author?: PostAuthor;
  content: string;
  createdAt: Date;
  // Set when this comment is a reply to another comment. One level deep —
  // see PostsService.getPost.
  parentId?: string | null;
  likes?: { id: string, userId: string }[];
  // Only populated on top-level comments returned from GET /posts/:id.
  replies?: CommentDto[];
}

export interface CommunityDto {
  id: string;
  name: string;
  description?: string;
  iconUrl?: string;
  coverUrl?: string;
  category?: string;
  privacy: 'PUBLIC' | 'PRIVATE';
  createdAt: Date;
  _count?: { members: number };
  myRole?: 'ADMIN' | 'MOD' | 'MEMBER';
}

export interface CommunityDetailsDto extends CommunityDto {
  rooms: ChannelDto[];
  isMember: boolean;
  myRole?: 'ADMIN' | 'MOD' | 'MEMBER';
  pinnedAppIds: string[];
}

export interface ChannelDto {
  id: string;
  name: string;
  type: string;
  channelType: 'TEXT' | 'ANNOUNCEMENT' | 'VOICE';
  voiceRoomName?: string;
}

export interface CommunityMemberDto {
  id: string;
  userId: string;
  role: 'ADMIN' | 'MOD' | 'MEMBER';
  joinedAt: Date;
  user: {
    username: string;
    profile?: { displayName?: string; avatarUrl?: string };
  };
}

export interface CommunityPostDto {
  id: string;
  communityId: string;
  authorId: string;
  content: string;
  mediaUrl?: string;
  createdAt: Date;
  editedAt?: Date;
  author: {
    username: string;
    profile?: { displayName?: string; avatarUrl?: string };
  };
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
}

export interface CommunityPostCommentDto {
  id: string;
  postId: string;
  authorId: string;
  content: string;
  createdAt: Date;
  author: {
    username: string;
    profile?: { displayName?: string; avatarUrl?: string };
  };
}

export interface CommunityInviteDto {
  code: string;
  link: string;
  expiresAt?: Date;
  maxUses?: number;
  useCount: number;
}

export interface StoryItemDto {
  id: string;
  storyId: string;
  name: string;
  brand?: string;
  price?: number;
  isForSale: boolean;
  sellerId?: string;
  buyerId?: string;
  soldAt?: Date;
  createdAt: Date;
}

export interface StoryLikeDto {
  id: string;
  storyId: string;
  userId: string;
  createdAt: Date;
}

export interface StoryCommentDto {
  id: string;
  storyId: string;
  userId: string;
  text: string;
  createdAt: Date;
}

export interface StoryRankDto {
  id: string;
  storyId: string;
  userId: string;
  value: number;
  createdAt: Date;
}

export interface Sticker {
  emoji: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
}

// PUBLIC = today's default, visible to everyone. CONTACTS = "Status" —
// visible only to accepted friends, never carries StoryItem products.
export type StoryVisibility = 'PUBLIC' | 'CONTACTS';

export interface StoryViewDto {
  id: string;
  storyId: string;
  viewerId: string;
  viewer?: UserProfile;
  viewedAt: Date;
}

export interface StoryDto {
  id: string;
  userId: string;
  author?: UserProfile;
  mediaUrl?: string;
  textContent?: string;
  backgroundColor?: string;
  musicUrl?: string;
  musicTitle?: string;
  stickers?: Sticker[];
  // null/undefined = general ephemeral story; set = a labeled "of the Day" post (e.g. "OOTD", "COTD")
  label?: string | null;
  visibility: StoryVisibility;
  createdAt: Date;
  expiresAt: Date;
  likes?: StoryLikeDto[];
  comments?: StoryCommentDto[];
  ranks?: StoryRankDto[];
  items?: StoryItemDto[];
  // Owner-only population (GET /stories/:id/viewers); viewedByMe drives the
  // chat-row ring's colored-vs-grey state for the caller specifically.
  views?: StoryViewDto[];
  viewedByMe?: boolean;
  giftTotal?: number;
  giftCount?: number;
}

export type PaymentRequestStatus = 'PENDING' | 'PAID' | 'DECLINED' | 'CANCELLED';

/** Financial Engine (Phase 2) primitive — "ask someone to pay you", the
 * feature behind WalletScreen's Request button. Never touches the ledger
 * itself; accepting one is a normal sendMasheleni transfer. */
export interface PaymentRequestDto {
  id: string;
  requesterId: string;
  requester?: UserProfile;
  payerId: string;
  payer?: UserProfile;
  amount: number;
  memo?: string | null;
  status: PaymentRequestStatus;
  createdAt: Date;
  respondedAt?: Date | null;
}

export type ChessCategory = 'bullet' | 'blitz' | 'rapid' | 'untimed';
export type ChessStatus = 'active' | 'draw' | 'white_won' | 'black_won' | 'aborted';
export type ChessEndReason =
  | 'checkmate' | 'resignation' | 'timeout' | 'stalemate' | 'agreement'
  | 'repetition' | 'insufficient' | 'fifty_move' | 'aborted';

export interface ChessPlayerDto {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface ChessMoveRecord {
  san: string;
  from: string;
  to: string;
  /** Mover's clock after the move, milliseconds (null for untimed / older games). */
  clk: number | null;
}

export interface ChessGameDto {
  id: string;
  whiteId: string;
  blackId: string;
  whitePlayer?: ChessPlayerDto;
  blackPlayer?: ChessPlayerDto;
  pgn: string;
  fen: string;
  status: ChessStatus;
  endReason?: ChessEndReason | null;
  timeControl: number; // base seconds, 0 for untimed
  increment: number; // seconds added per move
  category: ChessCategory;
  rated: boolean;
  whiteRating?: number | null;
  blackRating?: number | null;
  whiteRatingChange?: number | null;
  blackRatingChange?: number | null;
  drawOfferBy?: string | null;
  moves: ChessMoveRecord[];
  turn: 'w' | 'b';
  clockRunning: boolean;
  /** Clocks as of serverNow (ms); count down locally while clockRunning. */
  whiteClockMs: number;
  blackClockMs: number;
  whiteTime: number; // seconds, kept for older clients
  blackTime: number;
  serverNow: number;
  lastMoveAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ChessMovePayload {
  gameId: string;
  from: string;
  to: string;
  promotion?: string;
}

export interface ChessJoinQueuePayload {
  timeControl: number;
  increment?: number;
  rated?: boolean;
}

export interface ChessRatingDto {
  rating: number;
  peak: number;
  games: number;
  wins: number;
  losses: number;
  draws: number;
  provisional: boolean;
}

export interface LudoSeatDto {
  seatIndex: number;
  userId: string | null;
  isAI: boolean;
  displayName: string;
  avatarUrl?: string | null;
  diceSkin?: string;
  /** The player left or stopped responding; the computer finishes their tokens. */
  forfeited?: boolean;
}

/** What just happened, so every screen can animate the same thing. */
export interface LudoAction {
  seq: number;
  type: 'start' | 'roll' | 'move' | 'left' | 'finish';
  seat: number;
  dice?: number;
  /** The roll could not be used. */
  passed?: 'no_moves' | 'three_sixes';
  tokenIndex?: number;
  from?: number;
  to?: number;
  arrowFrom?: number;
  captured?: { seat: number; token: number; from: number }[];
  extraTurn?: 'six' | 'capture' | 'home';
  /** Played by the computer because the clock ran out. */
  auto?: boolean;
}

export interface LudoReward {
  coins: number;
  xp: number;
  place: number;
}

export interface LudoGameDto {
  id: string;
  mode: LudoMode;
  variant: LudoVariant;
  seats: LudoSeatDto[];
  tokens: number[][];
  currentSeat: number;
  diceValue: number | null;
  consecutiveSixes: number;
  status: 'waiting' | 'active' | 'finished' | 'cancelled';
  winnerTeam: number | null;
  /** Team indexes in finishing order. */
  ranking: number[];
  captures: number[];
  entryFee: number;
  roomCode: string | null;
  turnDeadline: string | null;
  missedTurns: number[];
  lastAction: LudoAction | null;
  rewards: Record<string, LudoReward> | null;
  seq: number;
  /** The server's clock when it sent this, so countdowns ignore phone clock drift. */
  serverNow?: number;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface LudoProfileDto {
  userId: string;
  coins: number;
  xp: number;
  played: number;
  wins: number;
  captures: number;
  winStreak: number;
  bestStreak: number;
  diceSkin: string;
  ownedSkins: string[];
  dailyStreak: number;
  dailyAvailable: boolean;
  dailyAmount: number;
}

export interface LudoLeaderRow {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  wins: number;
  played: number;
  xp: number;
  coins: number;
}

export interface LudoRollPayload {
  gameId: string;
  userId: string;
}

export interface LudoMovePayload {
  gameId: string;
  userId: string;
  tokenIndex: number;
}

export interface LudoJoinQueuePayload {
  mode: LudoMode;
  userId: string;
  displayName: string;
}

export interface LudoStartAIPayload {
  mode: LudoMode;
  userId: string;
  displayName: string;
  humanSeats?: number; // how many of the mode's seats the requesting user fills as extra "solo" testers; defaults to 1
}

// ============================================================
// Word Battle — Wordle Duel, Boggle, Scrabble. All three are
// 1v1, server-authoritative (dictionary + secrets live only on
// the API). Mobile only ever sees a per-seat-sanitized DTO.
// ============================================================

export type WordBattleMode = 'WORDLE' | 'BOGGLE' | 'SCRABBLE';
export type WordBattleDifficulty = 'easy' | 'medium' | 'hard';

export interface WordBattleSeatDto {
  seatIndex: number;
  userId: string | null;
  isAI: boolean;
  displayName: string;
}

// ---- Wordle Duel ----

export type LetterState = 'correct' | 'present' | 'absent';

export interface WordleGuessDto {
  seatIndex: number;
  word: string;
  letters: LetterState[];
}

export interface WordleStateDto {
  wordLength: number;
  maxGuesses: number;
  guesses: WordleGuessDto[];
  finishedSeats: number[]; // seats that solved or exhausted guesses
  solvedSeats: number[]; // seats that guessed correctly
  revealWord?: string; // only present once both seats are finished
}

// ---- Boggle ----

export interface BoggleFoundWordDto {
  seatIndex: number;
  word: string;
  points: number;
}

export interface BoggleStateDto {
  grid: string[]; // row-major, size*size letters ('QU' counts as one cell)
  size: number;
  durationSeconds: number;
  startedAt: string; // ISO timestamp
  scores: number[]; // per seat, running total
  wordCounts: number[]; // per seat, how many words found so far (words hidden until reveal)
  revealed?: BoggleFoundWordDto[]; // populated once time is up
}

// ---- Scrabble ----

export interface ScrabbleTileDto {
  letter: string; // '' for a placed blank
  value: number;
}

export interface ScrabbleBoardCellDto {
  tile: ScrabbleTileDto | null;
  premium: 'TW' | 'DW' | 'TL' | 'DL' | 'STAR' | null;
}

export interface ScrabbleMoveDto {
  seatIndex: number;
  wordsFormed: string[];
  points: number;
  passed?: boolean;
  exchanged?: boolean;
}

export interface ScrabbleStateDto {
  board: ScrabbleBoardCellDto[][]; // 15x15
  rack: ScrabbleTileDto[]; // only the requesting seat's own rack
  opponentRackCount: number;
  bagCount: number;
  scores: number[];
  currentSeat: number;
  lastMove: ScrabbleMoveDto | null;
  consecutivePasses: number;
  isFirstMove: boolean;
}

export type WordBattleAnyStateDto = WordleStateDto | BoggleStateDto | ScrabbleStateDto;

export interface WordBattleGameDto {
  id: string;
  mode: WordBattleMode;
  seats: WordBattleSeatDto[];
  state: WordBattleAnyStateDto;
  status: 'active' | 'finished';
  winnerSeat: number | null;
  wager: number;
  createdById: string;
}

export interface WordBattleJoinQueuePayload {
  mode: WordBattleMode;
  userId: string;
  displayName: string;
}

export interface WordBattleStartAIPayload {
  mode: WordBattleMode;
  userId: string;
  displayName: string;
  difficulty: WordBattleDifficulty;
}

export interface ScrabblePlacement {
  row: number;
  col: number;
  letter: string; // uppercase letter this tile represents (post-blank-assignment)
  fromRackIndex: number; // index into the player's rack of the tile used
}

// ============================================================
// Marketplace — buy, sell and auction anything, paid from the
// LifeOS wallet.
// ============================================================

export type ListingType = 'FIXED' | 'AUCTION';
export type ListingStatus = 'ACTIVE' | 'SOLD' | 'EXPIRED' | 'CANCELLED';
export type ItemCondition = 'NEW' | 'LIKE_NEW' | 'GOOD' | 'FAIR';

export interface MarketplaceBidDto {
  id: string;
  listingId: string;
  bidderId: string;
  bidder?: UserProfile & { username?: string };
  amount: number;
  createdAt: Date;
}

export interface MarketplaceListingDto {
  id: string;
  sellerId: string;
  seller?: { id: string; username: string; profile?: UserProfile };
  title: string;
  description?: string;
  category: string;
  condition: ItemCondition;
  images: string[];
  listingType: ListingType;
  price: number;
  status: ListingStatus;
  auctionEndsAt?: Date | null;
  currentBid?: number | null;
  currentBidderId?: string | null;
  buyerId?: string | null;
  soldAt?: Date | null;
  createdAt: Date;
  bids?: MarketplaceBidDto[];
}

// ============================================================
// Guranda Runtime — platform evolution seed types (see the
// "Guranda Platform Evolution" architecture doc). These are the
// shared contracts a first external mini-app/capability developer
// would import from @guranda/sdk; nothing in the product consumes
// them yet since no third-party capability exists today.
// ============================================================

/**
 * Declared by a mini-app/capability so the Guranda Runtime's Capability
 * Registry can discover what it exposes and what it needs — the manifest
 * equivalent of a NestJS module's ToolDefinition[] (see
 * apps/api/src/tool-registry/tool-registry.types.ts), but for something
 * built outside this repo rather than a first-party module.
 */
export interface CapabilityManifest {
  /** Unique, dot-namespaced, e.g. "acme.trip-planner". */
  key: string;
  name: string;
  version: string; // semver
  description: string;
  /** Identity/wallet scopes this capability needs — matches CapabilityGrant.scope shape. */
  requiredScopes: string[];
  /** Tools this capability exposes, in the same JsonSchema shape as ToolDefinition.inputSchema. */
  tools: {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
    sensitive: boolean;
  }[];
  /** Distinct `renderAs` widget types this capability's tools can produce — empty if it's text-only. */
  widgets: string[];
  /** Voice verbs recognized for this capability's widgets (from WIDGET_ACTION_CATALOG), for a future voice-command surface listing what's sayable. */
  voiceInteractions: string[];
}

export interface MentionRef {
  targetType: string;
  targetId: string;
}

export interface NotificationDto {
  id: string;
  userId: string;
  type: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  readAt?: Date | null;
  createdAt: Date;
}

export interface ReactionTypeDto {
  key: string;
  label: string;
  icon: string;
  amount: number;
  creatorSharePct: number;
}

// ============================================================
// Widget Interaction Contract (Guranda Engine Architecture, Phase 1).
// Shared source of truth for both sides of a `renderAs`-tagged AI widget:
// the API's WidgetActionResolver uses it to match a raw user utterance
// against the ACTIVE widget's declared actions and resolve next/previous/
// select locally (no LLM round-trip); AiWidgetRenderer (mobile) uses it to
// know which actions a given widget type supports at all. Keyed by the same
// renderAs string ToolDefinition.renderAs already uses — no new identifier
// introduced. See docs/19_AI_Engine_Audit_And_Design.md §10.
//
// Only 'next' | 'previous' | 'select' are actually dispatched without the
// LLM today (WidgetActionResolver, apps/api/src/ai-runtime). The rest of the
// vocabulary is declared here honestly as "a widget of this renderAs type
// supports this action conceptually" — 'compare'/'buy'/'save'/'share' still
// go through the normal tool-calling path via the LLM; they are not faked
// as short-circuited just because they're listed.
export type WidgetActionKey =
  | 'next'
  | 'previous'
  | 'select'
  | 'compare'
  | 'buy'
  | 'save'
  | 'share'
  | 'cancel'
  | 'track';

export interface WidgetActionSpec {
  /** Which actions a widget of this renderAs type conceptually supports. */
  actions: WidgetActionKey[];
  /** Natural-language phrases (lowercase, substring-matched) that trigger each action. */
  voicePhrases: Partial<Record<WidgetActionKey, string[]>>;
}

// 'select' has no phrase list — it fires only on an explicit ordinal ("the
// second one", "number 3"), never on a bare verb like "show me"/"open",
// which would false-positive against a genuinely new, unrelated request
// ("show me hotels in Durban") whenever a widget happened to still be active
// from an earlier search. Precision over recall for the LLM-bypass path.
const LIST_VOICE_PHRASES: Partial<Record<WidgetActionKey, string[]>> = {
  next: ['next', 'the next one', 'next one'],
  previous: ['previous', 'go back', 'the last one', 'previous one', 'back'],
  compare: ['compare'],
  save: ['save'],
  share: ['share'],
};

const LIST_ACTIONS: WidgetActionKey[] = ['next', 'previous', 'select', 'compare', 'save', 'share'];

/** Every `renderAs` value currently emitted by a ToolDefinition (see
 * apps/api/src/tool-registry) maps to a spec here. The 8 list-shaped types
 * share one component (WidgetCard) and the same action set; trip-list and
 * ride-status are single-purpose and get their own narrower specs. */
export const WIDGET_ACTION_CATALOG: Record<string, WidgetActionSpec> = {
  'product-list': { actions: [...LIST_ACTIONS, 'buy'], voicePhrases: { ...LIST_VOICE_PHRASES, buy: ['buy', 'buy it', 'buy this one', 'purchase it'] } },
  'stay-list': { actions: LIST_ACTIONS, voicePhrases: LIST_VOICE_PHRASES },
  'flight-list': { actions: LIST_ACTIONS, voicePhrases: LIST_VOICE_PHRASES },
  'car-list': { actions: LIST_ACTIONS, voicePhrases: LIST_VOICE_PHRASES },
  'listing-list': { actions: LIST_ACTIONS, voicePhrases: LIST_VOICE_PHRASES },
  'carfind-list': { actions: LIST_ACTIONS, voicePhrases: LIST_VOICE_PHRASES },
  'store-list': { actions: LIST_ACTIONS, voicePhrases: LIST_VOICE_PHRASES },
  'property-list': { actions: LIST_ACTIONS, voicePhrases: LIST_VOICE_PHRASES },
  'trip-list': { actions: ['next', 'previous', 'select'], voicePhrases: { next: LIST_VOICE_PHRASES.next, previous: LIST_VOICE_PHRASES.previous } },
  'ride-status': { actions: ['cancel', 'track'], voicePhrases: { cancel: ['cancel', 'cancel the ride', 'cancel it'], track: ['track', 'where is my ride', 'track it'] } },
};

/** Ordinal words a "select the Nth item" utterance commonly uses — resolved
 * to a zero-based index by WidgetActionResolver. Kept here (not duplicated
 * server/client) since both a future voice-hint UI and the resolver need it. */
export const ORDINAL_WORDS: Record<string, number> = {
  first: 0, second: 1, third: 2, fourth: 3, fifth: 4,
  sixth: 5, seventh: 6, eighth: 7, ninth: 8, tenth: 9,
  last: -1, // resolved against itemCount at call time, not a fixed index
};

// ============================================================
// Guranda Engine — Phase 1 substrate (docs/16_Product_Vision_Master.md /
// docs/17_Product_Audit_And_Mapping.md "digital operating system"
// architecture). Mirrors apps/api/prisma/schema.prisma's Feature/
// Blueprint/ConnectorProvider models exactly — string literal unions here
// match the Prisma enum member names 1:1 so a value from the API needs no
// translation on the client. See apps/api/src/features, apps/api/src/
// blueprints, apps/api/src/connectors, apps/api/src/widget-registry, and
// apps/api/src/tool-registry/tool-registry.controller.ts (GET /tools) for
// the producers of these shapes.
// ============================================================

export type FeatureStatus = 'DRAFT' | 'TESTING' | 'PUBLISHED' | 'PRIVATE' | 'UNLISTED' | 'DEPRECATED' | 'ARCHIVED';
export type FeaturePricingType = 'FREE' | 'PAID' | 'SUBSCRIPTION';
export type MarketplaceVisibility = 'PRIVATE' | 'SHARED' | 'PUBLIC' | 'ORGANIZATION' | 'MARKETPLACE';
export type BlueprintStatus = 'DRAFT' | 'TESTING' | 'PUBLISHED' | 'DEPRECATED' | 'ARCHIVED';
export type BlueprintRunStatus = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';
export type ConnectorCategory = 'SOCIAL' | 'RIDE' | 'MEDIA' | 'PRODUCTIVITY' | 'MESSAGING';
export type ConnectorAuthType = 'OAUTH2' | 'API_KEY' | 'NONE';

export interface FeatureDto {
  id: string;
  name: string;
  description: string;
  createdByUserId: string;
  status: FeatureStatus;
  visibility: MarketplaceVisibility;
  category: string;
  icon: string;
  gradientColors: string[];
  pricingType: FeaturePricingType;
  price: number;
  currentVersionId?: string | null;
  currentVersion?: FeatureVersionDto | null;
  versions?: FeatureVersionDto[];
  createdAt: Date;
  updatedAt: Date;
}

export interface FeatureVersionDto {
  id: string;
  featureId: string;
  versionLabel: string;
  /** Dot-namespaced ToolDefinition.name values this Feature composes, e.g. "ride.request". */
  actionNames: string[];
  /** WidgetDefinition.id values (== renderAs) this Feature's actions can produce. */
  widgetIds: string[];
  permissionsRequired: string[];
  changelog?: string | null;
  createdAt: Date;
}

export interface FeatureInstallationDto {
  id: string;
  featureId: string;
  userId: string;
  versionId: string;
  installedAt: Date;
  uninstalledAt?: Date | null;
}

export interface BlueprintDto {
  id: string;
  name: string;
  description: string;
  createdByUserId: string;
  visibility: MarketplaceVisibility;
  status: BlueprintStatus;
  /** Feature.id values this Blueprint depends on — may be empty. */
  requiredFeatureIds: string[];
  /** Reuses FeaturePricingType — SUBSCRIPTION is not implemented for Blueprints yet (see BlueprintMarketplaceService.purchase). */
  pricingType: FeaturePricingType;
  price: number;
  versions?: BlueprintVersionDto[];
  createdAt: Date;
  updatedAt: Date;
}

export interface BlueprintStep {
  actionName: string;
  /** May contain "{{variable}}" placeholders resolved against BlueprintRun.variables at execution time (Phase 2). */
  inputTemplate: Record<string, unknown>;
}

export interface BlueprintVersionDto {
  id: string;
  blueprintId: string;
  versionLabel: string;
  steps: BlueprintStep[];
  changelog?: string | null;
  createdAt: Date;
}

/** POST /blueprints/versions/:versionId/run request body — mirrors RunBlueprintDto (apps/api/src/blueprints/dto/run-blueprint.dto.ts) exactly. */
export interface RunBlueprintRequestDto {
  variables: Record<string, string | number>;
}

export interface BlueprintRunDto {
  id: string;
  blueprintId: string;
  versionId: string;
  userId: string;
  variables: Record<string, unknown>;
  status: BlueprintRunStatus;
  stepResults: Array<{ actionName: string; status: string; output?: unknown; error?: string }>;
  startedAt: Date;
  completedAt?: Date | null;
  errorMessage?: string | null;
}

export interface ConnectorProviderDto {
  id: string;
  key: string;
  displayName: string;
  category: ConnectorCategory;
  authType: ConnectorAuthType;
  /** True only when real, working credentials exist today — never faked as connected. */
  isConfigured: boolean;
  docsUrl?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// Serializable projection of ToolDefinition (apps/api/src/tool-registry/
// tool-registry.types.ts) returned by GET /tools — drops the `handler` /
// `describeAction` / `describeResult` functions, which can't cross the
// wire, and keeps everything else as-is.
export interface ToolRegistryEntryDto {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  permissionKey: string;
  legacyAliases?: string[];
  sensitive: boolean;
  module: string;
  defaultGranted: boolean;
  renderAs?: string;
  backgroundCapable?: boolean;
  requiresCapabilityGrant?: boolean;
}

// Mirrors apps/api/src/widget-registry/widget-registry.types.ts's
// WidgetDefinition — returned by GET /widgets.
export interface WidgetRegistryEntryDto {
  id: string;
  renderAs: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

// ============================================================
// Feature Builder (Phase 3) — AI-assisted generation of a Feature draft
// from a natural-language request, plus the Feature Workshop's real
// step-by-step sandbox test runner. See apps/api/src/features/
// feature-builder.service.ts and apps/api/src/blueprints/
// blueprint-execution.service.ts (runSteps) for the producers of these
// shapes. Nothing here is auto-published — a draft only ever becomes a
// real Feature via POST /features/builder/save-draft, which reuses
// FeaturesService's own Phase 1 validation.
// ============================================================

export interface GenerateFeatureDraftDto {
  description: string;
}

/** One action the AI selected for a draft — real ToolRegistryEntryDto fields, not just a bare name, so the Workshop UI can show why it was picked and what input it expects. */
export interface FeatureDraftActionDto {
  actionName: string;
  description: string;
  permissionKey: string;
  sensitive: boolean;
  renderAs?: string | null;
  inputSchema: Record<string, unknown>;
}

export interface FeatureDraftDto {
  name: string;
  description: string;
  category: string;
  icon: string;
  /** Ordered — the sequence the actions should run in. */
  actions: FeatureDraftActionDto[];
  widgetIds: string[];
  /** Derived server-side from actions[].permissionKey — never taken from the model directly. */
  permissionsRequired: string[];
  /** Honest gaps: either the model's own "I can't do X" notes, or an action/widget it named that didn't exist and was dropped. Empty when the request is fully achievable today. */
  unachievableNotes: string[];
}

export interface SaveFeatureDraftDto {
  name: string;
  description: string;
  category: string;
  icon: string;
  gradientColors?: string[];
  actionNames: string[];
  widgetIds?: string[];
  permissionsRequired?: string[];
}

/**
 * Per-step test input for POST /features/builder/test-run, aligned by
 * array index with `actionNames` (testInput[i] is the input object for
 * actionNames[i]; a shorter array leaves trailing steps with `{}`).
 */
export interface FeatureTestRunRequestDto {
  actionNames: string[];
  testInput?: Record<string, unknown>[];
  variables?: Record<string, string | number>;
}

export interface FeatureTestRunStepDto {
  actionName: string;
  status: 'success' | 'failed';
  output?: unknown;
  error?: string;
  durationMs: number;
}

export interface FeatureTestRunResultDto {
  steps: FeatureTestRunStepDto[];
  overallStatus: 'success' | 'failed';
}

// ============================================================
// Feature & Blueprint Marketplace (Phase 4). Real money through the same
// internal wallet ledger every other paid flow in this codebase uses — see
// apps/api/src/features/feature-marketplace.service.ts and apps/api/src/
// blueprints/blueprint-marketplace.service.ts for the producers of these
// shapes. No external payment processor, nothing mocked.
// ============================================================

export type FeatureSubscriptionStatus = 'ACTIVE' | 'CANCELLED' | 'EXPIRED';

export interface FeaturePurchaseDto {
  id: string;
  featureId: string;
  buyerUserId: string;
  sellerUserId: string;
  pricePaid: number;
  transactionId?: string | null;
  purchasedAt: Date;
  refundedAt?: Date | null;
}

export interface FeatureSubscriptionDto {
  id: string;
  featureId: string;
  userId: string;
  status: FeatureSubscriptionStatus;
  pricePerPeriod: number;
  periodStart: Date;
  periodEnd: Date;
  autoRenew: boolean;
  createdAt: Date;
}

export interface FeatureReviewDto {
  id: string;
  featureId: string;
  userId: string;
  rating: number;
  comment?: string | null;
  createdAt: Date;
  /** Present when the review is returned as part of a stats bundle (see FeatureWithStatsDto), never on a bare create response. */
  user?: { id: string; username: string };
}

export interface FeatureStatsDto {
  averageRating: number;
  reviewCount: number;
  installCount: number;
  purchaseCount: number;
}

/** GET /features/:id's shape — the plain FeatureDto plus real, live-computed stats and the latest reviews. */
export interface FeatureWithStatsDto extends FeatureDto {
  createdByUser?: { id: string; username: string };
  stats: FeatureStatsDto;
  reviews: FeatureReviewDto[];
}

export interface ReviewFeatureRequestDto {
  rating: number;
  comment?: string;
}

export interface BlueprintPurchaseDto {
  id: string;
  blueprintId: string;
  buyerUserId: string;
  sellerUserId: string;
  pricePaid: number;
  transactionId?: string | null;
  purchasedAt: Date;
  refundedAt?: Date | null;
}

export interface BlueprintReviewDto {
  id: string;
  blueprintId: string;
  userId: string;
  rating: number;
  comment?: string | null;
  createdAt: Date;
  user?: { id: string; username: string };
}

export interface BlueprintStatsDto {
  averageRating: number;
  reviewCount: number;
  purchaseCount: number;
}

/** GET /blueprints/:id's shape — the plain BlueprintDto plus real, live-computed stats and the latest reviews. */
export interface BlueprintWithStatsDto extends BlueprintDto {
  createdByUser?: { id: string; username: string };
  stats: BlueprintStatsDto;
  reviews: BlueprintReviewDto[];
}

export interface ReviewBlueprintRequestDto {
  rating: number;
  comment?: string;
}

