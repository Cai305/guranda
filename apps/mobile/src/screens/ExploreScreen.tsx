import React, { useState, useCallback, useRef, useMemo, useEffect } from 'react';
import { View, Text, FlatList, TouchableOpacity, Share, ActivityIndicator, TextInput, Alert, Modal, Platform } from 'react-native';
import CachedImage from '../components/CachedImage';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { GRADIENTS } from '../theme';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { fetchApi } from '../utils/api';
import { PostDto, CampaignDto } from '@mxit2/types';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import ChallengeCard, { ChallengeSummary } from '../components/ChallengeCard';
import PostMediaCarousel from '../components/PostMediaCarousel';
import LiveStreamCard from '../components/LiveStreamCard';
import VideoCard, { VideoMeta } from '../components/VideoCard';
import ForYouHome from '../components/explore/ForYouHome';
import EventMiniCard, { EventCardData } from '../components/cards/EventMiniCard';
import { toLiveStream, enterLiveStream, fetchLiveRooms, RealLiveStream } from '../data/liveApi';
import { useEffectiveModules, openModule, LifeModule } from '../config/modules';
import {
  StreamItem, StatusItem, PerformanceItem, buildAllStream, fetchMorePosts, fetchMoreChallenges, fetchMoreVideos,
  fetchMoreLive, fetchMoreStatuses, fetchMoreEvents, fetchMoreAds, fetchMorePerformances,
} from '../data/exploreStream';

const CHALLENGE_CATEGORIES = [
  'DANCE', 'COMEDY', 'FITNESS', 'GAMING', 'PHOTOGRAPHY', 'COOKING',
  'BUSINESS', 'MUSIC', 'LIFESTYLE', 'SPORTS', 'COUPLES', 'SPONSORED',
];

const FEED_PAGE_SIZE = 20;
const FILTERS = ['All', 'Posts', 'Videos', 'Challenges', 'Live', 'Mini Apps'] as const;
type ExploreFilter = typeof FILTERS[number];

// Compact X-style relative time — "13h", "3d", "just now" — instead of a
// full locale date string, matching the reference feed's density.
function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function timeRemaining(endAt: string): string {
  const ms = new Date(endAt).getTime() - Date.now();
  if (ms <= 0) return 'Ended';
  const hrs = Math.floor(ms / 3_600_000);
  if (hrs < 1) return `${Math.max(1, Math.floor(ms / 60_000))}m left`;
  if (hrs < 24) return `${hrs}h left`;
  return `${Math.floor(hrs / 24)}d left`;
}

// FlatList's onEndReached never fires on web here — confirmed live: scrolled
// a real device-width viewport all the way to a measured distanceFromBottom
// of exactly 0 on both the "All" and "Posts" lists, with no pagination
// request ever going out. Tried the RN-standard fix first — a manual
// onScroll handler reading nativeEvent.contentSize/layoutMeasurement — and
// that ALSO never fired the load, which points at those synthetic
// measurements themselves being unreliable on react-native-web (the same
// underlying layout-measurement gap onEndReached depends on), not just
// onEndReached's own threshold math. This hook sidesteps RN's synthetic
// layer entirely: react-native-web's ScrollView exposes the real underlying
// DOM node via the documented `getScrollableNode()` imperative method
// (vendor/react-native/FlatList/index.js forwards straight to it), so a
// plain native 'scroll' listener on that node reads real, always-current
// scrollTop/scrollHeight/clientHeight — the same values a direct DOM
// inspection confirmed were trustworthy while diagnosing this. Native
// platforms are untouched (this is a no-op there) since onEndReached
// already works fine on iOS/Android.
const NEAR_BOTTOM_PX = 600;
function useWebNearBottomScroll(enabled: boolean, ref: React.RefObject<any>, onNearBottom: () => void) {
  const onNearBottomRef = useRef(onNearBottom);
  onNearBottomRef.current = onNearBottom;
  useEffect(() => {
    if (Platform.OS !== 'web' || !enabled) return;
    let node: any = null;
    let cancelled = false;
    let rafId: number | undefined;
    const handleScroll = () => {
      if (!node) return;
      if (node.scrollTop + node.clientHeight >= node.scrollHeight - NEAR_BOTTOM_PX) {
        onNearBottomRef.current();
      }
    };
    const attach = () => {
      if (cancelled) return;
      node = ref.current?.getScrollableNode?.();
      if (!node) { rafId = requestAnimationFrame(attach); return; }
      node.addEventListener('scroll', handleScroll, { passive: true });
    };
    attach();
    return () => {
      cancelled = true;
      if (rafId !== undefined) cancelAnimationFrame(rafId);
      node?.removeEventListener('scroll', handleScroll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ref]);
}

// Status/story row — the "who has stories" ring UX doesn't fit a mixed
// vertical stream, so this reads as a compact card instead: avatar in a
// colored ring (dim once viewed, matching TopBar/ChatListScreen's own
// viewed-vs-unviewed ring convention), tap opens the same real
// StoryViewerScreen the rest of the app uses.
function StatusStreamCard({ status, onPress }: { status: StatusItem; onPress: () => void }) {
  const styles = useThemedStyles(({ COLORS, RADIUS }) => ({
    card: {
      flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12,
      backgroundColor: COLORS.surface, borderRadius: RADIUS.lg,
      borderWidth: 1, borderColor: COLORS.border, padding: 12,
    },
    ring: {
      width: 52, height: 52, borderRadius: 26, borderWidth: 2,
      borderColor: status.viewedByMe ? COLORS.border : COLORS.primary,
      alignItems: 'center' as const, justifyContent: 'center' as const, overflow: 'hidden' as const,
      backgroundColor: (status.backgroundColor || COLORS.primary) + '33',
    },
    avatarImg: { width: '100%' as const, height: '100%' as const },
    avatarText: { color: COLORS.text, fontWeight: '800' as const, fontSize: 18 },
    info: { flex: 1 },
    name: { color: COLORS.text, fontWeight: '800' as const, fontSize: 14.5 },
    preview: { color: COLORS.textMuted, fontSize: 12.5, marginTop: 2 },
    badge: {
      backgroundColor: 'rgba(139,92,246,0.12)', borderRadius: RADIUS.pill,
      paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1, borderColor: 'rgba(139,92,246,0.3)',
    },
    badgeText: { color: COLORS.primary, fontWeight: '700' as const, fontSize: 11 },
  }));
  const displayName = status.author.displayName || status.author.username || 'User';
  return (
    <TouchableOpacity activeOpacity={0.85} style={styles.card} onPress={onPress}>
      <View style={styles.ring}>
        {status.author.avatarUrl ? (
          <CachedImage source={{ uri: status.author.avatarUrl }} style={styles.avatarImg} contentFit="cover" />
        ) : (
          <Text style={styles.avatarText}>{displayName.charAt(0).toUpperCase()}</Text>
        )}
      </View>
      <View style={styles.info}>
        <Text style={styles.name}>{displayName}</Text>
        <Text style={styles.preview} numberOfLines={1}>
          {status.textContent || (status.mediaUrl ? 'Photo status' : 'Status update')}
        </Text>
      </View>
      <View style={styles.badge}><Text style={styles.badgeText}>STATUS</Text></View>
    </TouchableOpacity>
  );
}

// A "Sync" post in the All list — same row-card family as StatusStreamCard
// (thumbnail + name + one-line preview + a kind badge) since a performance
// is much closer to "a status you tap into" than a full video-grid tile.
function PerformanceStreamCard({ performance, onPress }: { performance: PerformanceItem; onPress: () => void }) {
  const { theme } = useTheme();
  const styles = useThemedStyles(({ COLORS, RADIUS }) => ({
    card: {
      flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12,
      backgroundColor: COLORS.surface, borderRadius: RADIUS.lg,
      borderWidth: 1, borderColor: COLORS.border, padding: 12,
    },
    thumb: {
      width: 52, height: 52, borderRadius: RADIUS.md, overflow: 'hidden' as const,
      backgroundColor: COLORS.surfaceElevated, alignItems: 'center' as const, justifyContent: 'center' as const,
    },
    thumbImg: { width: '100%' as const, height: '100%' as const },
    info: { flex: 1 },
    name: { color: COLORS.text, fontWeight: '800' as const, fontSize: 14.5 },
    preview: { color: COLORS.textMuted, fontSize: 12.5, marginTop: 2 },
    badge: {
      backgroundColor: 'rgba(139,92,246,0.12)', borderRadius: RADIUS.pill,
      paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1, borderColor: 'rgba(139,92,246,0.3)',
    },
    badgeText: { color: COLORS.primary, fontWeight: '700' as const, fontSize: 11 },
  }));
  return (
    <TouchableOpacity activeOpacity={0.85} style={styles.card} onPress={onPress}>
      <View style={styles.thumb}>
        {performance.thumbnailUrl ? (
          <CachedImage source={{ uri: performance.thumbnailUrl }} style={styles.thumbImg} contentFit="cover" />
        ) : (
          <Ionicons name="mic" size={20} color={theme.COLORS.textMuted} />
        )}
      </View>
      <View style={styles.info}>
        <Text style={styles.name} numberOfLines={1}>{performance.caption || performance.song?.title || 'Edited clip'}</Text>
        {performance.song ? (
          <Text style={styles.preview} numberOfLines={1}>♫ {performance.song.title} — {performance.song.artistName}</Text>
        ) : (
          <Text style={styles.preview} numberOfLines={1}>Edited with music, text &amp; effects</Text>
        )}
      </View>
      <View style={styles.badge}><Text style={styles.badgeText}>SYNC</Text></View>
    </TouchableOpacity>
  );
}

// Sponsored/platform Campaign card — same hero-banner family as
// renderHeroChallenge/renderHeroLive (gradient block, pill badge, title +
// subtitle) so it reads as "one more kind of hero card", not a bolted-on ad
// unit. Impression is logged once per campaign per screen visit the moment
// this mounts (it only mounts once its FlatList row actually renders); the
// click is real too — POST /campaigns/:id/click before following actionRoute.
function AdStreamCard({ campaign, navigation, onImpression }: { campaign: CampaignDto; navigation: any; onImpression: (id: string) => void }) {
  const styles = useThemedStyles(({ RADIUS }) => ({
    card: { borderRadius: RADIUS.lg, overflow: 'hidden' as const, minHeight: 150, padding: 16, justifyContent: 'space-between' as const },
    badge: { alignSelf: 'flex-start' as const, backgroundColor: 'rgba(0,0,0,0.28)', borderRadius: RADIUS.pill, paddingHorizontal: 12, paddingVertical: 5 },
    badgeText: { color: '#fff', fontSize: 11, fontWeight: '800' as const, letterSpacing: 0.3 },
    title: { color: '#fff', fontSize: 20, fontWeight: '800' as const },
    subtitle: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5, marginTop: 3 },
    ctaRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6, marginTop: 12 },
    ctaText: { color: '#fff', fontWeight: '700' as const, fontSize: 13 },
  }));

  useEffect(() => {
    onImpression(campaign.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaign.id]);

  const badgeLabel = campaign.type === 'PLATFORM_UPDATE' ? 'PLATFORM UPDATE' : campaign.createdByBusinessId ? 'SPONSORED' : 'PROMOTED';

  const handlePress = () => {
    fetchApi(`/campaigns/${campaign.id}/click`, { method: 'POST' }).catch(() => {});
    const route = campaign.actionRoute;
    if (route?.name) navigation.navigate(route.name, route.params);
  };

  return (
    <TouchableOpacity activeOpacity={0.9} onPress={handlePress}>
      <LinearGradient colors={GRADIENTS.golden} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
        <View style={styles.badge}><Text style={styles.badgeText}>{badgeLabel}</Text></View>
        <View>
          <Text style={styles.title} numberOfLines={2}>{campaign.title}</Text>
          <Text style={styles.subtitle} numberOfLines={2}>{campaign.description}</Text>
          <View style={styles.ctaRow}>
            <Text style={styles.ctaText}>{campaign.actionLabel}</Text>
            <Ionicons name="arrow-forward" size={14} color="#fff" />
          </View>
        </View>
      </LinearGradient>
    </TouchableOpacity>
  );
}

export default function ExploreScreen({ navigation }: any) {
  const { user } = useAuth();
  const { socket } = useSocket();
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<ExploreFilter>('All');
  // Explore opens straight into the full-screen For You stream; 'browse' is
  // the classic list with search and filters.
  const [mode, setMode] = useState<'foryou' | 'browse'>('foryou');
  const [feedMode, setFeedMode] = useState<'forYou' | 'following'>('forYou');
  const [posts, setPosts] = useState<PostDto[]>([]);
  const [challenges, setChallenges] = useState<ChallengeSummary[]>([]);
  const [challengeCategory, setChallengeCategory] = useState<string | null>(null);
  const [challengeSubTab, setChallengeSubTab] = useState<'feed' | 'browse'>('feed');
  const [trending, setTrending] = useState<{ posts: PostDto[]; challenges: ChallengeSummary[]; live: RealLiveStream[]; videos: VideoMeta[]; trends: any[]; trendLabels: { label: string; count: number }[] } | null>(null);
  const [trendingLoading, setTrendingLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [newPostCount, setNewPostCount] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [createSheetOpen, setCreateSheetOpen] = useState(false);
  // The single post currently most-visible in the viewport — gates which
  // carousel (if any) is allowed to mount/play a video, so scrolled-off posts
  // never keep decoding video in the background.
  const [visiblePostId, setVisiblePostId] = useState<string | null>(null);
  const cursorRef = useRef<string | null>(null);
  const listRef = useRef<FlatList<PostDto>>(null);
  const allListRef = useRef<FlatList<StreamItem>>(null);
  const challengesListRef = useRef<FlatList<ChallengeSummary>>(null);
  // Dedupes view-impression calls per post per screen visit — reset only on
  // a real feed refetch (mode switch or pull-to-refresh), not on scroll.
  const viewedIds = useRef(new Set<string>());

  // ── "All" stream's own infinite scroll ──────────────────────────────────
  // The initial All stream is a curated round-robin from /trending's fixed
  // snapshot (top ~15 posts, ~10 challenges/live/videos) — a real but finite
  // page. buildAllStream's weighted-round-robin mix reports back *which*
  // types actually ran dry while laying out the current stream (allStreamExhaustedRef,
  // set below); loadMoreAll only bothers fetching more of those, each from
  // its own real paginated source, each independent of the type-specific
  // tabs' own cursors so switching tabs never cross-contaminates them:
  //  - posts: /posts (For You, reranked) — the deep, ever-renewing backbone
  //  - challenges: /challenges skip/take (listActive's own ordering)
  //  - videos: /videos/feed cursor (the same real feed ImmersiveFeedScreen uses)
  //  - live: /live/rooms, the full uncapped listing
  // Each of these draws from a DIFFERENT ranking than what seeded the
  // initial trending snapshot for that type (momentum/views/viewer-count
  // vs. these sources' own ordering), so results can legitimately overlap —
  // every one is de-duped against a per-type "seen id" set rather than
  // assumed disjoint.
  const [allExtraPosts, setAllExtraPosts] = useState<PostDto[]>([]);
  const [allHasMore, setAllHasMore] = useState(true);
  const allPostsCursorRef = useRef<string | null>(null);
  const allSeenPostIds = useRef<Set<string>>(new Set());

  const [allExtraChallenges, setAllExtraChallenges] = useState<ChallengeSummary[]>([]);
  const [allChallengesHasMore, setAllChallengesHasMore] = useState(true);
  const allChallengesSkipRef = useRef(0);
  const allSeenChallengeIds = useRef<Set<string>>(new Set());

  const [allExtraVideos, setAllExtraVideos] = useState<VideoMeta[]>([]);
  const [allVideosHasMore, setAllVideosHasMore] = useState(true);
  const allVideosCursorRef = useRef<string | null>(null);
  const allSeenVideoIds = useRef<Set<string>>(new Set());

  const [allExtraLive, setAllExtraLive] = useState<RealLiveStream[]>([]);
  const [allLiveHasMore, setAllLiveHasMore] = useState(true);
  const allSeenLiveIds = useRef<Set<string>>(new Set());

  // Status/events/ads have no separate "curated trending snapshot" the way
  // posts/challenges/videos/live do — they start empty and are seeded by
  // the same continuation fetchers loadMoreAll otherwise only uses for
  // "more", fired once alongside fetchTrending (see fetchTrending below).
  const [allStatuses, setAllStatuses] = useState<StatusItem[]>([]);
  const [allStatusesHasMore, setAllStatusesHasMore] = useState(true);
  const allSeenStatusIds = useRef<Set<string>>(new Set());

  const [allEvents, setAllEvents] = useState<EventCardData[]>([]);
  const [allEventsHasMore, setAllEventsHasMore] = useState(true);
  const allEventsSkipRef = useRef(0);
  const allSeenEventIds = useRef<Set<string>>(new Set());

  const [allAds, setAllAds] = useState<CampaignDto[]>([]);
  const [allAdsHasMore, setAllAdsHasMore] = useState(true);
  const allAdsCursorRef = useRef<string | null>(null);
  const allSeenAdIds = useRef<Set<string>>(new Set());

  const [allPerformances, setAllPerformances] = useState<PerformanceItem[]>([]);
  const [allPerformancesHasMore, setAllPerformancesHasMore] = useState(true);
  const allPerformancesCursorRef = useRef<string | null>(null);
  const allSeenPerformanceIds = useRef<Set<string>>(new Set());
  // An ad's impression is logged once per card per screen visit, the
  // instant it enters the mixed stream — same one-shot dedupe pattern as
  // viewedIds above, just scoped to campaign ids instead of post ids.
  const impressedAdIds = useRef<Set<string>>(new Set());

  const [allLoadingMore, setAllLoadingMore] = useState(false);
  // Populated after every allStream recompute (see the useEffect near the
  // allStream useMemo) — read by loadMoreAll to decide which of the 8
  // sources above are actually worth fetching more of right now.
  const allStreamExhaustedRef = useRef<Set<StreamItem['kind']>>(new Set());

  // ── Challenges "Browse" tab's own infinite scroll ───────────────────────
  // GET /challenges already supports real skip/take pagination server-side —
  // the screen just never used it before, always fetching one flat page.
  const [challengesHasMore, setChallengesHasMore] = useState(true);
  const [challengesLoadingMore, setChallengesLoadingMore] = useState(false);
  const challengesSkipRef = useRef(0);
  const CHALLENGES_PAGE_SIZE = 20;

  // ── Live tab: the real, complete listing ────────────────────────────────
  // /trending's `live` field is deliberately capped to the top 10 by viewer
  // count (a curated highlight for the "All" stream's interleave) — the
  // dedicated Live tab shouldn't inherit that cap. /live/rooms (the same
  // endpoint LiveScreen.tsx's own "All" tag uses) returns every room that's
  // actually live right now, no truncation (see live.service.ts's listLive
  // comment: "Discovery reorders, doesn't truncate"). No cursor pagination
  // needed — "how many are live right now" is already a natural, small bound.
  const [liveRooms, setLiveRooms] = useState<RealLiveStream[]>([]);
  const [liveRoomsLoading, setLiveRoomsLoading] = useState(false);

  const effectiveModules = useEffectiveModules();
  // Real "discoverable" set — apps not yet installed from the store, per the
  // same registry the Home rail and the Mini Apps store already use. No
  // fabricated "new to you" signal beyond that real installable status.
  const discoverableApps = useMemo(
    () => effectiveModules.filter((m) => m.status === 'installable'),
    [effectiveModules],
  );

  useFocusEffect(
    useCallback(() => {
      if (filter === 'All') {
        fetchTrending();
      } else if (filter === 'Live') {
        fetchLiveRoomsForExplore();
      } else if (filter === 'Posts') {
        fetchFeed();
      } else if (filter === 'Challenges') {
        fetchChallenges();
      }
      // Videos is never a real tab state — tapping its chip navigates
      // straight to ImmersiveFeedScreen (see filterChips below). Mini Apps
      // needs no fetch — the registry is already loaded client-side.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filter, feedMode, challengeCategory])
  );

  // Live "new posts" signal — X-style: never silently splice new items into
  // a feed the user is actively scrolled through, just surface a count and
  // let them opt into refreshing (see the banner in the feed's ListHeader).
  React.useEffect(() => {
    if (!socket || filter !== 'Posts') return;
    const handler = (payload: { authorId: string }) => {
      if (payload.authorId === user?.userId) return; // own post — already visible via navigation-back refetch
      setNewPostCount((c) => c + 1);
    };
    socket.on('post_created', handler);
    return () => {
      socket.off('post_created', handler);
    };
  }, [socket, filter, user?.userId]);

  const fetchChallenges = async () => {
    try {
      setLoading(true);
      challengesSkipRef.current = 0;
      const cat = challengeCategory ? `&category=${challengeCategory}` : '';
      const res = await fetchApi(`/challenges?take=${CHALLENGES_PAGE_SIZE}${cat}`);
      if (res.ok) {
        const data: ChallengeSummary[] = await res.json();
        setChallenges(data);
        challengesSkipRef.current = data.length;
        setChallengesHasMore(data.length === CHALLENGES_PAGE_SIZE);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const loadMoreChallenges = async () => {
    if (challengesLoadingMore || !challengesHasMore) return;
    try {
      setChallengesLoadingMore(true);
      const cat = challengeCategory ? `&category=${challengeCategory}` : '';
      const res = await fetchApi(`/challenges?take=${CHALLENGES_PAGE_SIZE}&skip=${challengesSkipRef.current}${cat}`);
      if (res.ok) {
        const data: ChallengeSummary[] = await res.json();
        setChallenges((prev) => [...prev, ...data]);
        challengesSkipRef.current += data.length;
        setChallengesHasMore(data.length === CHALLENGES_PAGE_SIZE);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setChallengesLoadingMore(false);
    }
  };

  const fetchTrending = async () => {
    try {
      setTrendingLoading(true);
      const res = await fetchApi('/trending');
      if (res.ok) {
        const data = await res.json();
        setTrending({
          posts: data.posts,
          challenges: data.challenges,
          live: (data.live as any[]).map(toLiveStream),
          videos: data.videos ?? [],
          trends: data.trends ?? [],
          trendLabels: data.trendLabels ?? [],
        });
        // Reset the "All" stream's own continuation pagination — a fresh
        // trending snapshot means a fresh curated prefix to de-dupe against,
        // for all 4 independently-continued sources.
        allSeenPostIds.current = new Set((data.posts as PostDto[]).map((p) => p.id));
        allPostsCursorRef.current = null;
        setAllExtraPosts([]);
        setAllHasMore(true);
        allSeenChallengeIds.current = new Set((data.challenges as ChallengeSummary[]).map((c) => c.id));
        allChallengesSkipRef.current = 0;
        setAllExtraChallenges([]);
        setAllChallengesHasMore(true);
        allSeenVideoIds.current = new Set(((data.videos ?? []) as VideoMeta[]).map((v) => v.id));
        allVideosCursorRef.current = null;
        setAllExtraVideos([]);
        setAllVideosHasMore(true);
        allSeenLiveIds.current = new Set((data.live as any[]).map((l) => l.id));
        setAllExtraLive([]);
        setAllLiveHasMore(true);
        // Status/events/ads have no curated slice inside /trending — reset
        // their own state and pull an initial page from each real source in
        // parallel, so the very first render of the "All" stream already
        // has a chance to mix them in rather than only after the user
        // scrolls near the bottom.
        allSeenStatusIds.current = new Set();
        setAllStatuses([]);
        setAllStatusesHasMore(true);
        allSeenEventIds.current = new Set();
        allEventsSkipRef.current = 0;
        setAllEvents([]);
        setAllEventsHasMore(true);
        allSeenAdIds.current = new Set();
        allAdsCursorRef.current = null;
        setAllAds([]);
        setAllAdsHasMore(true);
        allSeenPerformanceIds.current = new Set();
        allPerformancesCursorRef.current = null;
        setAllPerformances([]);
        setAllPerformancesHasMore(true);
        await Promise.all([loadMoreStatusesForAll(), loadMoreEventsForAll(), loadMoreAdsForAll(), loadMorePerformancesForAll()]);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setTrendingLoading(false);
    }
  };

  const loadMorePostsForAll = async () => {
    const { items, nextCursor } = await fetchMorePosts(allPostsCursorRef.current, allSeenPostIds.current);
    setAllExtraPosts((prev) => [...prev, ...items]);
    allPostsCursorRef.current = nextCursor;
    setAllHasMore(nextCursor !== null);
  };

  const loadMoreChallengesForAll = async () => {
    const { items, nextSkip, hasMore } = await fetchMoreChallenges(allChallengesSkipRef.current, allSeenChallengeIds.current);
    allChallengesSkipRef.current = nextSkip;
    setAllExtraChallenges((prev) => [...prev, ...items]);
    setAllChallengesHasMore(hasMore);
  };

  const loadMoreVideosForAll = async () => {
    const { items, nextCursor } = await fetchMoreVideos(allVideosCursorRef.current, allSeenVideoIds.current);
    setAllExtraVideos((prev) => [...prev, ...items]);
    allVideosCursorRef.current = nextCursor;
    setAllVideosHasMore(nextCursor !== null);
  };

  const loadMoreLiveForAll = async () => {
    const { items } = await fetchMoreLive(allSeenLiveIds.current);
    setAllExtraLive((prev) => [...prev, ...items]);
    setAllLiveHasMore(items.length > 0);
  };

  const loadMoreStatusesForAll = async () => {
    const { items } = await fetchMoreStatuses(allSeenStatusIds.current);
    setAllStatuses((prev) => [...prev, ...items]);
    setAllStatusesHasMore(items.length > 0);
  };

  const loadMoreEventsForAll = async () => {
    const { items, nextSkip, hasMore } = await fetchMoreEvents(allEventsSkipRef.current, allSeenEventIds.current);
    allEventsSkipRef.current = nextSkip;
    setAllEvents((prev) => [...prev, ...items]);
    setAllEventsHasMore(hasMore);
  };

  const loadMoreAdsForAll = async () => {
    const { items, nextCursor } = await fetchMoreAds(allAdsCursorRef.current, allSeenAdIds.current);
    setAllAds((prev) => [...prev, ...items]);
    allAdsCursorRef.current = nextCursor;
    setAllAdsHasMore(nextCursor !== null);
  };

  const loadMorePerformancesForAll = async () => {
    const { items, nextCursor } = await fetchMorePerformances(allPerformancesCursorRef.current, allSeenPerformanceIds.current);
    setAllPerformances((prev) => [...prev, ...items]);
    allPerformancesCursorRef.current = nextCursor;
    setAllPerformancesHasMore(nextCursor !== null);
  };

  const loadMoreAll = async () => {
    if (filter !== 'All' || allLoadingMore) return;
    const exhausted = allStreamExhaustedRef.current;
    const jobs: Promise<void>[] = [];
    if (exhausted.has('post') && allHasMore) jobs.push(loadMorePostsForAll());
    if (exhausted.has('challenge') && allChallengesHasMore) jobs.push(loadMoreChallengesForAll());
    if (exhausted.has('video') && allVideosHasMore) jobs.push(loadMoreVideosForAll());
    if (exhausted.has('live') && allLiveHasMore) jobs.push(loadMoreLiveForAll());
    if (exhausted.has('status') && allStatusesHasMore) jobs.push(loadMoreStatusesForAll());
    if (exhausted.has('event') && allEventsHasMore) jobs.push(loadMoreEventsForAll());
    if (exhausted.has('ad') && allAdsHasMore) jobs.push(loadMoreAdsForAll());
    if (exhausted.has('performance') && allPerformancesHasMore) jobs.push(loadMorePerformancesForAll());
    if (jobs.length === 0) return;
    try {
      setAllLoadingMore(true);
      await Promise.all(jobs);
    } catch (e) {
      console.error(e);
    } finally {
      setAllLoadingMore(false);
    }
  };

  const fetchLiveRoomsForExplore = async () => {
    try {
      setLiveRoomsLoading(true);
      setLiveRooms(await fetchLiveRooms());
    } catch (e) {
      console.error(e);
    } finally {
      setLiveRoomsLoading(false);
    }
  };

  const uploadTrend = (label?: string) => {
    navigation.navigate('CreateStory', label ? { mode: 'trend', label } : { mode: 'trend' });
  };

  // Trend stories come back with a flattened `author` (not the nested
  // `user` shape StoryViewerScreen's groups expect) — reshape into a single
  // one-story "group" so the existing full-screen viewer just works.
  const openTrendStory = (story: any) => {
    navigation.navigate('StoryViewer', {
      groups: [{ userId: story.userId, user: story.author, stories: [story] }],
      initialGroupIndex: 0,
    });
  };

  // /posts (For You) reranks its raw pool by score before paginating, so it
  // can't hand back a reliable cursor as "the last post in this page" the
  // way /posts/following (plain chronological order) can — it returns an
  // explicit { posts, nextCursor } envelope instead; see posts.service.ts's
  // getFeed for why deriving the cursor from the reranked page would silently
  // skip posts. /posts/following keeps returning a plain PostDto[].
  const fetchFeed = async () => {
    try {
      setLoading(true);
      viewedIds.current.clear();
      cursorRef.current = null;
      setNewPostCount(0);
      if (feedMode === 'following') {
        const res = await fetchApi(`/posts/following?take=${FEED_PAGE_SIZE}`);
        if (res.ok) {
          const data: PostDto[] = await res.json();
          setPosts(data);
          cursorRef.current = data.length ? String(data[data.length - 1].createdAt) : null;
          setHasMore(data.length === FEED_PAGE_SIZE);
        }
      } else {
        const res = await fetchApi(`/posts?take=${FEED_PAGE_SIZE}`);
        if (res.ok) {
          const data: { posts: PostDto[]; nextCursor: string | null } = await res.json();
          setPosts(data.posts);
          cursorRef.current = data.nextCursor;
          setHasMore(data.nextCursor !== null);
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const loadMorePosts = async () => {
    if (loadingMore || !hasMore || !cursorRef.current || filter !== 'Posts') return;
    try {
      setLoadingMore(true);
      if (feedMode === 'following') {
        const res = await fetchApi(`/posts/following?take=${FEED_PAGE_SIZE}&cursor=${encodeURIComponent(cursorRef.current)}`);
        if (res.ok) {
          const data: PostDto[] = await res.json();
          setPosts((prev) => [...prev, ...data]);
          cursorRef.current = data.length ? String(data[data.length - 1].createdAt) : cursorRef.current;
          setHasMore(data.length === FEED_PAGE_SIZE);
        }
      } else {
        const res = await fetchApi(`/posts?take=${FEED_PAGE_SIZE}&cursor=${encodeURIComponent(cursorRef.current)}`);
        if (res.ok) {
          const data: { posts: PostDto[]; nextCursor: string | null } = await res.json();
          setPosts((prev) => [...prev, ...data.posts]);
          cursorRef.current = data.nextCursor;
          setHasMore(data.nextCursor !== null);
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingMore(false);
    }
  };

  const refreshWithNewPosts = () => {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
    fetchFeed();
  };

  // Real DOM-level scroll-to-bottom detection for web — see
  // useWebNearBottomScroll's own comment above for why this exists
  // alongside (not instead of) each list's onEndReached prop.
  useWebNearBottomScroll(filter === 'All', allListRef, loadMoreAll);
  useWebNearBottomScroll(filter === 'Posts', listRef, loadMorePosts);
  useWebNearBottomScroll(filter === 'Challenges' && challengeSubTab === 'browse', challengesListRef, loadMoreChallenges);

  const handleFollow = async (authorId: string) => {
    try {
      setPosts(prev => prev.map(p => (
        p.authorId === authorId && p.author
          ? { ...p, author: { ...p.author, isFollowedByMe: !p.author.isFollowedByMe } }
          : p
      )));
      await fetchApi(`/users/${authorId}/follow`, { method: 'POST' });
    } catch (e) {
      console.error(e);
      fetchFeed();
    }
  };

  const onViewableItemsChanged = useRef(({ viewableItems }: any) => {
    // Most-visible item drives which post's video (if any) is allowed to
    // mount — picking viewableItems[0] rather than tracking a whole set
    // keeps at most one video decoding at a time, TikTok/Instagram-style.
    const first = viewableItems[0]?.item;
    setVisiblePostId(first?.kind ? (first.kind === 'post' ? first.data.id : null) : (first?.id ?? null));
    for (const v of viewableItems) {
      const raw = v.item;
      const post: PostDto | undefined = raw?.kind === 'post' ? raw.data : (raw?.id && !raw.kind ? raw : undefined);
      const postId = post?.id;
      if (!postId || viewedIds.current.has(postId)) continue;
      viewedIds.current.add(postId);
      fetchApi(`/posts/${postId}/view`, { method: 'POST' }).catch(() => {});
    }
  }).current;

  const handleLike = async (postId: string) => {
    try {
      const applyLike = (list: PostDto[]) => list.map(p => {
        if (p.id === postId) {
          const hasLiked = p.likes?.some(l => l.userId === user?.userId);
          return {
            ...p,
            likes: hasLiked
              ? p.likes?.filter(l => l.userId !== user?.userId)
              : [...(p.likes || []), { id: 'temp', userId: user?.userId as string }]
          };
        }
        return p;
      });
      setPosts(applyLike);
      setTrending(prev => prev ? { ...prev, posts: applyLike(prev.posts) } : prev);
      // The "All" tab's own infinite-scroll continuation posts (loaded past
      // the initial /trending snapshot) live in this separate array — a like
      // on one of those never touches `trending.posts`, so without this the
      // request still succeeds server-side while the card on screen never
      // shows it (and a confused re-tap silently un-likes it instead).
      setAllExtraPosts(applyLike);
      await fetchApi(`/posts/${postId}/like`, { method: 'POST' });
    } catch (e) {
      console.error(e);
      if (filter === 'Posts') fetchFeed(); else fetchTrending();
    }
  };

  const handleRepost = async (postId: string) => {
    try {
      const applyRepost = (list: PostDto[]) => list.map(p => {
        if (p.id === postId) {
          const hasReposted = p.reposts?.some(r => r.userId === user?.userId);
          return {
            ...p,
            reposts: hasReposted
              ? p.reposts?.filter(r => r.userId !== user?.userId)
              : [...(p.reposts || []), { id: 'temp', userId: user?.userId as string }]
          };
        }
        return p;
      });
      setPosts(applyRepost);
      setTrending(prev => prev ? { ...prev, posts: applyRepost(prev.posts) } : prev);
      setAllExtraPosts(applyRepost);
      await fetchApi(`/posts/${postId}/repost`, { method: 'POST' });
    } catch (e) {
      console.error(e);
      if (filter === 'Posts') fetchFeed(); else fetchTrending();
    }
  };

  const handleBookmark = async (postId: string) => {
    try {
      const applyBookmark = (list: PostDto[]) => list.map(p => (
        p.id === postId ? { ...p, isBookmarkedByMe: !p.isBookmarkedByMe } : p
      ));
      setPosts(applyBookmark);
      setTrending(prev => prev ? { ...prev, posts: applyBookmark(prev.posts) } : prev);
      setAllExtraPosts(applyBookmark);
      await fetchApi(`/posts/${postId}/bookmark`, { method: 'POST' });
    } catch (e) {
      console.error(e);
      if (filter === 'Posts') fetchFeed(); else fetchTrending();
    }
  };

  const handleShare = async (item: PostDto) => {
    try {
      await Share.share({
        message: item.content ? `${item.content}\n\n— ${item.author?.displayName || 'Guranda'}` : 'Shared from Guranda',
      });
    } catch (e) {
      console.error(e);
    }
  };

  const submitPostReport = async (postId: string, reason: string) => {
    try {
      const res = await fetchApi(`/posts/${postId}/report`, { method: 'POST', body: JSON.stringify({ reason }) });
      if (!res.ok) throw new Error();
      Alert.alert('Reported', 'Thanks — our team will review this post.');
    } catch {
      Alert.alert('Couldn\'t send report', 'Please try again.');
    }
  };

  const handleReportPost = (postId: string) => {
    Alert.alert('Report post', 'Why are you reporting this?', [
      { text: 'Spam', onPress: () => submitPostReport(postId, 'spam') },
      { text: 'Harassment', onPress: () => submitPostReport(postId, 'harassment') },
      { text: 'Nudity or sexual content', onPress: () => submitPostReport(postId, 'nudity') },
      { text: 'Violence', onPress: () => submitPostReport(postId, 'violence') },
      { text: 'Misinformation', onPress: () => submitPostReport(postId, 'misinformation') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const { theme } = useTheme();
  const { COLORS, TYPOGRAPHY } = theme;

  const styles = useThemedStyles(({ COLORS, TYPOGRAPHY, RADIUS }) => ({
    container: {
      flex: 1,
      backgroundColor: COLORS.background,
    },
    header: {
      paddingHorizontal: 20,
      paddingTop: 10,
      paddingBottom: 4,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    subtitle: {
      color: COLORS.textMuted,
      fontSize: 13,
      lineHeight: 18,
      marginTop: 6,
      marginBottom: 14,
    },
    searchBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: COLORS.surface,
      borderRadius: RADIUS.pill,
      borderWidth: 1,
      borderColor: COLORS.border,
      paddingHorizontal: 14,
      marginBottom: 12,
    },
    searchInput: {
      flex: 1,
      color: COLORS.text,
      paddingVertical: 10,
      fontSize: 14,
    },
    // RN-web collapses a horizontal FlatList's own scroll container to a
    // near-zero height when it has no explicit `style` height of its own —
    // contentContainerStyle's padding alone doesn't establish it. Without
    // this, the pill chips get clipped down to a sliver and whatever
    // renders next overlaps them. Applied via the FlatList's `style` prop,
    // not contentContainerStyle.
    filterChipsScroll: {
      height: 44,
      flexGrow: 0,
      flexShrink: 0,
    },
    filterRow: {
      paddingHorizontal: 20,
      paddingBottom: 14,
      gap: 8,
      alignItems: 'center',
    },
    filterChip: {
      paddingHorizontal: 16,
      paddingVertical: 9,
      borderRadius: RADIUS.pill,
      backgroundColor: COLORS.glass,
      borderWidth: 1,
      borderColor: COLORS.glassBorder,
    },
    filterChipActive: {
      backgroundColor: COLORS.primary,
      borderColor: COLORS.primary,
    },
    filterChipText: {
      color: COLORS.textMuted,
      fontSize: 13,
      fontWeight: '700',
    },
    filterChipTextActive: {
      color: '#fff',
    },
    listContent: {
      paddingHorizontal: 20,
      paddingBottom: 80,
      gap: 12,
    },
    categoryChipsScroll: {
      height: 40,
      flexGrow: 0,
      flexShrink: 0,
    },
    categoryRow: {
      paddingHorizontal: 20,
      paddingBottom: 12,
      gap: 8,
      alignItems: 'center',
    },
    categoryChip: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: RADIUS.pill,
      backgroundColor: COLORS.glass,
      borderWidth: 1,
      borderColor: COLORS.glassBorder,
    },
    categoryChipActive: {
      backgroundColor: COLORS.primary,
      borderColor: COLORS.primary,
    },
    categoryChipText: {
      color: COLORS.textMuted,
      fontSize: 12,
      fontWeight: '700',
    },
    categoryChipTextActive: {
      color: '#fff',
    },
    postCard: {
      backgroundColor: COLORS.surface,
      padding: 16,
      borderRadius: 16,
    },
    postHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: 10,
    },
    followBtn: {
      backgroundColor: COLORS.text,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: RADIUS.pill,
    },
    followBtnText: {
      color: COLORS.background,
      fontWeight: '700',
      fontSize: 12,
    },
    postMoreBtn: {
      paddingHorizontal: 6,
      paddingVertical: 4,
      marginLeft: 4,
    },
    feedModeRow: {
      flexDirection: 'row',
      borderBottomWidth: 1,
      borderBottomColor: COLORS.border,
      marginBottom: 12,
    },
    feedModeTab: {
      paddingVertical: 10,
      paddingHorizontal: 4,
      marginRight: 24,
      borderBottomWidth: 2,
      borderBottomColor: 'transparent',
    },
    feedModeTabActive: {
      borderBottomColor: COLORS.primary,
    },
    feedModeText: {
      ...TYPOGRAPHY.body2,
      color: COLORS.textMuted,
      fontWeight: '600',
    },
    feedModeTextActive: {
      color: COLORS.text,
    },
    // Avatar sits in its own column sized as a percentage of the card (~14%,
    // within the 10-20% range X's layout uses), not a fixed pixel width, so
    // the proportion holds across device sizes. Content takes the rest via
    // postAuthorInfo's flex: 1.
    postAvatarCol: {
      width: '14%',
      alignItems: 'flex-start',
    },
    postAvatar: {
      width: '100%',
      aspectRatio: 1,
      maxWidth: 44,
      borderRadius: 999,
    },
    postAuthorInfo: {
      flex: 1,
      marginLeft: 4,
    },
    postNameRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    postAuthorName: {
      ...TYPOGRAPHY.body1,
      fontWeight: 'bold',
      flexShrink: 1,
    },
    postTime: {
      ...TYPOGRAPHY.body2,
      fontSize: 12,
      color: COLORS.textMuted,
      marginTop: 1,
    },
    postContent: {
      ...TYPOGRAPHY.body1,
      lineHeight: 22,
      marginBottom: 15,
    },
    postMediaWrap: {
      borderRadius: RADIUS.md,
      overflow: 'hidden',
      marginBottom: 15,
    },
    newPostsBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      alignSelf: 'center',
      backgroundColor: COLORS.primary,
      borderRadius: RADIUS.pill,
      paddingHorizontal: 16,
      paddingVertical: 9,
      marginBottom: 12,
      elevation: 3,
      shadowColor: COLORS.primary,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.35,
      shadowRadius: 6,
    },
    newPostsBannerText: {
      color: '#fff',
      fontWeight: '700',
      fontSize: 13,
    },
    postActions: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderTopWidth: 1,
      borderTopColor: COLORS.border,
      paddingTop: 12,
    },
    actionButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    actionButtonSolo: {
      alignItems: 'center',
    },
    actionText: {
      color: COLORS.textMuted,
      fontSize: 13,
    },
    loadMoreFooter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingVertical: 20,
    },
    loadMoreFooterText: {
      color: COLORS.textMuted,
      fontSize: 12.5,
    },
    emptyState: {
      alignItems: 'center',
      justifyContent: 'center',
      padding: 40,
      marginTop: 40,
    },
    emptyText: {
      ...TYPOGRAPHY.body1,
      color: COLORS.textMuted,
      marginTop: 15,
      textAlign: 'center',
    },
    fab: {
      position: 'absolute',
      // bottom is set dynamically via insets in JSX (matches ChatListScreen's
      // and AiFloatingOrb's insets.bottom + 76) — without that tab-bar-height
      // offset this renders underneath the bottom tab bar.
      bottom: 20,
      right: 20,
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: COLORS.primary,
      justifyContent: 'center',
      alignItems: 'center',
      elevation: 4,
      shadowColor: COLORS.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 4,
    },

    // ── Create-post action sheet ────────────────────────────
    sheetBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.5)',
      justifyContent: 'flex-end',
    },
    sheetCard: {
      backgroundColor: COLORS.surfaceElevated,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      paddingTop: 8,
      paddingBottom: 36,
    },
    sheetHandle: {
      width: 36,
      height: 4,
      borderRadius: 2,
      backgroundColor: COLORS.border,
      alignSelf: 'center',
      marginVertical: 10,
    },
    sheetTitle: {
      ...TYPOGRAPHY.h3,
      paddingHorizontal: 20,
      paddingBottom: 10,
      marginBottom: 6,
      borderBottomWidth: 1,
      borderBottomColor: COLORS.border,
    },
    sheetRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      paddingHorizontal: 20,
      paddingVertical: 13,
    },
    sheetIcon: {
      width: 42,
      height: 42,
      borderRadius: 21,
      justifyContent: 'center',
      alignItems: 'center',
    },
    sheetRowText: {
      flex: 1,
    },
    sheetRowLabel: {
      ...TYPOGRAPHY.body1,
      fontWeight: '700',
    },
    sheetRowHint: {
      color: COLORS.textMuted,
      fontSize: 12.5,
      marginTop: 1,
    },

    // ── Challenge sub-tabs ──────────────────────────────────
    challengeSubTabRow: {
      flexDirection: 'row',
      marginHorizontal: 20,
      marginBottom: 14,
      backgroundColor: COLORS.surface,
      borderRadius: RADIUS.md,
      padding: 4,
      borderWidth: 1,
      borderColor: COLORS.border,
    },
    challengeSubTab: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 9,
      borderRadius: RADIUS.sm,
    },
    challengeSubTabActive: {
      backgroundColor: COLORS.primary,
    },
    challengeSubTabText: {
      color: COLORS.textMuted,
      fontSize: 13,
      fontWeight: '700',
    },
    challengeSubTabTextActive: {
      color: '#fff',
    },

    // ── Featured "trending challenge" hero card, used in the All stream ──
    heroCard: {
      borderRadius: RADIUS.lg,
      overflow: 'hidden',
      minHeight: 150,
      padding: 16,
      justifyContent: 'space-between',
    },
    heroBadge: {
      alignSelf: 'flex-start',
      backgroundColor: 'rgba(0,0,0,0.28)',
      borderRadius: RADIUS.pill,
      paddingHorizontal: 12,
      paddingVertical: 5,
    },
    heroBadgeText: {
      color: '#fff',
      fontSize: 11,
      fontWeight: '800',
      letterSpacing: 0.3,
    },
    heroTitle: {
      color: '#fff',
      fontSize: 20,
      fontWeight: '800',
    },
    heroSubtitle: {
      color: 'rgba(255,255,255,0.75)',
      fontSize: 12.5,
      marginTop: 3,
    },

    // ── Mini-app discovery card, used in the All stream + Mini Apps filter ──
    miniAppCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: COLORS.surface,
      borderRadius: RADIUS.lg,
      borderWidth: 1,
      borderColor: COLORS.border,
      padding: 14,
    },
    miniAppIcon: {
      width: 46,
      height: 46,
      borderRadius: 14,
      justifyContent: 'center',
      alignItems: 'center',
    },
    miniAppInfo: {
      flex: 1,
    },
    miniAppNameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    miniAppName: {
      color: COLORS.text,
      fontSize: 14.5,
      fontWeight: '700',
    },
    miniAppNewBadge: {
      backgroundColor: 'rgba(52,211,153,0.14)',
      borderRadius: 6,
      paddingHorizontal: 6,
      paddingVertical: 2,
    },
    miniAppNewBadgeText: {
      color: '#34D399',
      fontSize: 9,
      fontWeight: '800',
      letterSpacing: 0.3,
    },
    miniAppTagline: {
      color: COLORS.textMuted,
      fontSize: 12.5,
      marginTop: 2,
    },
    miniAppTryBtn: {
      backgroundColor: '#34D399',
      borderRadius: 8,
      paddingHorizontal: 14,
      paddingVertical: 8,
    },
    miniAppTryBtnText: {
      color: '#07070C',
      fontSize: 12.5,
      fontWeight: '800',
    },

    // ── Live card used in the All stream ──
    liveHeroCard: {
      borderRadius: RADIUS.lg,
      overflow: 'hidden',
      minHeight: 140,
      padding: 16,
      justifyContent: 'space-between',
    },
    livePillRow: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 6,
      backgroundColor: 'rgba(0,0,0,0.3)',
      borderRadius: RADIUS.pill,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    liveDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: '#fff',
    },
    livePillText: {
      color: '#fff',
      fontSize: 10,
      fontWeight: '800',
    },
    liveTitle: {
      color: '#fff',
      fontSize: 18,
      fontWeight: '800',
    },
    liveSubtitle: {
      color: 'rgba(255,255,255,0.8)',
      fontSize: 12.5,
      marginTop: 2,
    },
    miniAppGridRow: {
      justifyContent: 'space-between',
    },

    // ── Trend strip — hashtag "of the day" stories, shown atop the All stream ──
    trendsHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 10,
    },
    uploadTrendBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: COLORS.primary,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: RADIUS.pill,
    },
    uploadTrendBtnText: {
      color: COLORS.surface,
      fontWeight: '700',
      fontSize: 13,
    },
    trendChipsScroll: {
      height: 42,
      flexGrow: 0,
      flexShrink: 0,
      marginBottom: 12,
    },
    trendChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: COLORS.surface,
      borderWidth: 1,
      borderColor: COLORS.border,
      borderRadius: RADIUS.pill,
      paddingHorizontal: 12,
      paddingVertical: 7,
    },
    trendChipText: {
      color: COLORS.text,
      fontWeight: '700',
      fontSize: 13,
    },
    trendChipCount: {
      color: COLORS.textMuted,
      fontSize: 12,
    },
    trendCardsScroll: {
      height: 196,
      flexGrow: 0,
      flexShrink: 0,
      marginBottom: 16,
    },
    trendCard: {
      width: 130,
    },
    trendCardImage: {
      width: 130,
      height: 170,
      borderRadius: RADIUS.md,
      backgroundColor: COLORS.surface,
    },
    trendCardImageFallback: {
      alignItems: 'center',
      justifyContent: 'center',
      padding: 10,
      borderWidth: 1,
      borderColor: COLORS.border,
    },
    trendCardFallbackText: {
      color: COLORS.textMuted,
      fontSize: 13,
      textAlign: 'center',
    },
    trendCardLabelChip: {
      position: 'absolute',
      top: 8,
      left: 8,
      backgroundColor: 'rgba(0,0,0,0.55)',
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: RADIUS.pill,
    },
    trendCardLabelText: {
      color: '#fff',
      fontWeight: '700',
      fontSize: 11,
    },
    trendCardAuthor: {
      color: COLORS.textMuted,
      fontSize: 12,
      marginTop: 6,
    },
    trendEmptyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginBottom: 14,
      padding: 14,
      backgroundColor: COLORS.surface,
      borderRadius: RADIUS.md,
      borderWidth: 1,
      borderColor: COLORS.border,
    },
    trendEmptyText: {
      color: COLORS.textMuted,
      fontSize: 13,
      flex: 1,
    },
  }));

  const searchLower = searchQuery.trim().toLowerCase();
  const matchesSearch = (text: string | null | undefined) =>
    !searchLower || (text ?? '').toLowerCase().includes(searchLower);

  // Extras feed straight into buildAllStream alongside the trending base,
  // not appended after it — so as more challenges/videos/live load in while
  // scrolling, the weighted round-robin interleaves them properly through the stream
  // instead of dumping them as an unmixed tail of whatever ran out last.
  const allStreamResult = useMemo(
    () => buildAllStream(
      [...(trending?.posts ?? []), ...allExtraPosts],
      [...(trending?.challenges ?? []), ...allExtraChallenges],
      [...(trending?.live ?? []), ...allExtraLive],
      [...(trending?.videos ?? []), ...allExtraVideos],
      discoverableApps,
      allStatuses,
      allEvents,
      allAds,
      allPerformances,
    ),
    [trending, discoverableApps, allExtraPosts, allExtraChallenges, allExtraLive, allExtraVideos, allStatuses, allEvents, allAds, allPerformances],
  );

  // Runs after render (not during buildAllStream's own memo) so loadMoreAll
  // — an imperative callback triggered later by user scroll — always reads
  // the exhausted-set that matches what's actually on screen right now.
  useEffect(() => {
    allStreamExhaustedRef.current = allStreamResult.exhausted;
  }, [allStreamResult]);

  const allStream = useMemo(() => {
    const items = allStreamResult.items;
    if (!searchLower) return items;
    return items.filter((item) => {
      if (item.kind === 'post') return matchesSearch(item.data.content) || matchesSearch(item.data.author?.displayName);
      if (item.kind === 'challenge') return matchesSearch(item.data.title);
      if (item.kind === 'live') return matchesSearch(item.data.title);
      if (item.kind === 'video') return matchesSearch(item.data.title);
      if (item.kind === 'status') return matchesSearch(item.data.textContent) || matchesSearch(item.data.author.displayName) || matchesSearch(item.data.author.username);
      if (item.kind === 'event') return matchesSearch(item.data.title) || matchesSearch(item.data.venue) || matchesSearch(item.data.city);
      if (item.kind === 'ad') return matchesSearch(item.data.title) || matchesSearch(item.data.description);
      if (item.kind === 'performance') return matchesSearch(item.data.caption) || matchesSearch(item.data.song?.title) || matchesSearch(item.data.song?.artistName) || matchesSearch(item.data.user.displayName);
      return matchesSearch(item.data.name) || matchesSearch(item.data.tagline);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allStreamResult, searchLower]);

  const visiblePosts = useMemo(
    () => (searchLower ? posts.filter((p) => matchesSearch(p.content) || matchesSearch(p.author?.displayName)) : posts),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [posts, searchLower],
  );
  const visibleChallenges = useMemo(
    () => (searchLower ? challenges.filter((c) => matchesSearch(c.title)) : challenges),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [challenges, searchLower],
  );
  const visibleLive = useMemo(
    () => (searchLower ? liveRooms.filter((l) => matchesSearch(l.title)) : liveRooms),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [liveRooms, searchLower],
  );
  const visibleApps = useMemo(
    () => (searchLower ? discoverableApps.filter((m) => matchesSearch(m.name) || matchesSearch(m.tagline)) : discoverableApps),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [discoverableApps, searchLower],
  );

  const renderPost = (item: PostDto) => {
    const hasLiked = item.likes?.some(l => l.userId === user?.userId);
    const hasReposted = item.reposts?.some(r => r.userId === user?.userId);
    const isBookmarked = !!item.isBookmarkedByMe;
    const displayName = item.author?.displayName || item.author?.username || 'User';
    const openDetail = () => navigation.navigate('PostComments', { postId: item.id });
    return (
      <View style={styles.postCard}>
        <TouchableOpacity activeOpacity={0.85} onPress={openDetail}>
          <View style={styles.postHeader}>
            <View style={styles.postAvatarCol}>
              <CachedImage
                source={{ uri: item.author?.avatarUrl || `https://api.dicebear.com/7.x/avataaars/png?seed=${displayName}` }}
                style={styles.postAvatar}
                transition={100}
              />
            </View>
            <View style={styles.postAuthorInfo}>
              <View style={styles.postNameRow}>
                <Text style={styles.postAuthorName} numberOfLines={1}>{displayName}</Text>
                {item.author?.verified && (
                  <Ionicons name="checkmark-circle" size={15} color={COLORS.primary} style={{ marginLeft: 3 }} />
                )}
              </View>
              <Text style={styles.postTime} numberOfLines={1}>
                {item.author?.username ? `@${item.author.username} · ` : ''}{timeAgo(item.createdAt as any)}
              </Text>
            </View>
            {item.authorId !== user?.userId && !item.author?.isFollowedByMe && (
              <TouchableOpacity style={styles.followBtn} onPress={() => handleFollow(item.authorId)}>
                <Text style={styles.followBtnText}>Follow</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.postMoreBtn} onPress={() => handleReportPost(item.id)} hitSlop={8}>
              <Ionicons name="ellipsis-vertical" size={16} color={COLORS.textMuted} />
            </TouchableOpacity>
          </View>
          {item.content ? <Text style={styles.postContent}>{item.content}</Text> : null}
          {item.media?.length ? (
            <View style={styles.postMediaWrap}>
              <PostMediaCarousel media={item.media} active={item.id === visiblePostId} />
            </View>
          ) : null}
        </TouchableOpacity>
        <View style={styles.postActions}>
          <TouchableOpacity style={styles.actionButton} onPress={() => navigation.navigate('PostComments', { postId: item.id })}>
            <Ionicons name="chatbubble-outline" size={18} color={COLORS.textMuted} />
            <Text style={styles.actionText}>{item.comments?.length || 0}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.actionButton} onPress={() => handleRepost(item.id)}>
            <Ionicons name="repeat-outline" size={18} color={hasReposted ? '#10B981' : COLORS.textMuted} />
            <Text style={[styles.actionText, hasReposted && { color: '#10B981' }]}>{item.reposts?.length || 0}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.actionButton} onPress={() => handleLike(item.id)}>
            <Ionicons name={hasLiked ? 'heart' : 'heart-outline'} size={18} color={hasLiked ? '#F43F5E' : COLORS.textMuted} />
            <Text style={[styles.actionText, hasLiked && { color: '#F43F5E' }]}>{item.likes?.length || 0}</Text>
          </TouchableOpacity>
          <View style={styles.actionButton}>
            <Ionicons name="stats-chart-outline" size={16} color={COLORS.textMuted} />
            <Text style={styles.actionText}>{item.views ?? 0}</Text>
          </View>
          <TouchableOpacity style={styles.actionButtonSolo} onPress={() => handleBookmark(item.id)}>
            <Ionicons name={isBookmarked ? 'bookmark' : 'bookmark-outline'} size={18} color={isBookmarked ? COLORS.gold : COLORS.textMuted} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.actionButtonSolo} onPress={() => handleShare(item)}>
            <Ionicons name="share-outline" size={18} color={COLORS.textMuted} />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderHeroChallenge = (item: ChallengeSummary) => (
    <TouchableOpacity activeOpacity={0.9} onPress={() => navigation.navigate('ChallengeDetail', { challengeId: item.id })}>
      <LinearGradient colors={GRADIENTS.aurora} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.heroCard}>
        <View style={styles.heroBadge}>
          <Text style={styles.heroBadgeText}>TRENDING CHALLENGE</Text>
        </View>
        <View>
          <Text style={styles.heroTitle} numberOfLines={2}>#{item.title}</Text>
          <Text style={styles.heroSubtitle}>{item._count?.entries ?? 0} entries · {timeRemaining(item.endAt)}</Text>
        </View>
      </LinearGradient>
    </TouchableOpacity>
  );

  const renderHeroLive = (item: RealLiveStream) => (
    <TouchableOpacity activeOpacity={0.9} onPress={() => enterLiveStream(item, user?.userId, navigation, trending?.live ?? [])}>
      <LinearGradient colors={GRADIENTS.live} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.liveHeroCard}>
        <View style={styles.livePillRow}>
          <View style={styles.liveDot} />
          <Text style={styles.livePillText}>LIVE</Text>
        </View>
        <View>
          <Text style={styles.liveTitle} numberOfLines={1}>{item.title}</Text>
          <Text style={styles.liveSubtitle}>{item.viewers} watching</Text>
        </View>
      </LinearGradient>
    </TouchableOpacity>
  );

  const renderMiniAppCard = (item: LifeModule) => (
    <View style={styles.miniAppCard}>
      <LinearGradient colors={item.gradient} style={styles.miniAppIcon}>
        <Ionicons name={item.icon as any} size={22} color="#fff" />
      </LinearGradient>
      <View style={styles.miniAppInfo}>
        <View style={styles.miniAppNameRow}>
          <Text style={styles.miniAppName}>{item.name}</Text>
          <View style={styles.miniAppNewBadge}>
            <Text style={styles.miniAppNewBadgeText}>DISCOVER</Text>
          </View>
        </View>
        <Text style={styles.miniAppTagline} numberOfLines={1}>{item.tagline}</Text>
      </View>
      <TouchableOpacity style={styles.miniAppTryBtn} onPress={() => openModule(navigation, item)}>
        <Text style={styles.miniAppTryBtnText}>Try it</Text>
      </TouchableOpacity>
    </View>
  );

  // TikTok-style full-screen swipe feed — a mix of everything, not just
  // videos: the same allStream items already on screen become the swipe
  // order, starting at whichever card was actually tapped (or the very
  // start, when opened from the "Videos" chip with no specific tap).
  const openImmersive = (initialKey?: string) => navigation.navigate('ImmersiveFeed', { items: allStream, initialKey });

  // Same reshape openTrendStory (above) uses — StoryViewerScreen expects a
  // `{userId, user, stories}` group; a status/story tapped from the mixed
  // stream is always a single-story "group" of one.
  const openStatusStory = (status: StatusItem) => {
    navigation.navigate('StoryViewer', {
      groups: [{ userId: status.author.id, user: status.author, stories: [status] }],
      initialGroupIndex: 0,
    });
  };

  const trackAdImpression = (campaignId: string) => {
    if (impressedAdIds.current.has(campaignId)) return;
    impressedAdIds.current.add(campaignId);
    fetchApi(`/campaigns/${campaignId}/impression`, { method: 'POST' }).catch(() => {});
  };

  // fullWidth so it stretches edge-to-edge and picks up the same theme
  // surface/border tokens as every other card in the stream — the default
  // EventMiniCard is a fixed 240-300px chat-bubble size (built for
  // ChatScreen's message attachments), which read as a small floating
  // island centered in the middle of a full-width list.
  const renderEventCard = (item: EventCardData) => (
    <EventMiniCard event={item} navigation={navigation} canBook fullWidth />
  );

  const renderStreamItem = ({ item }: { item: StreamItem }) => {
    if (item.kind === 'post') return renderPost(item.data);
    if (item.kind === 'challenge') return renderHeroChallenge(item.data);
    if (item.kind === 'live') return renderHeroLive(item.data);
    if (item.kind === 'video') return <VideoCard video={item.data} onPress={() => openImmersive(item.key)} />;
    if (item.kind === 'status') return <StatusStreamCard status={item.data} onPress={() => openStatusStory(item.data)} />;
    if (item.kind === 'event') return renderEventCard(item.data);
    if (item.kind === 'ad') return <AdStreamCard campaign={item.data} navigation={navigation} onImpression={trackAdImpression} />;
    if (item.kind === 'performance') return <PerformanceStreamCard performance={item.data} onPress={() => openImmersive(item.key)} />;
    return renderMiniAppCard(item.data);
  };

  const filterChips = (
    <FlatList
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.filterChipsScroll}
      data={FILTERS}
      keyExtractor={(item) => item}
      contentContainerStyle={styles.filterRow}
      renderItem={({ item }) => (
        <TouchableOpacity
          style={[styles.filterChip, filter === item && styles.filterChipActive]}
          onPress={() => (item === 'Videos' ? openImmersive() : setFilter(item))}
        >
          <Text style={[styles.filterChipText, filter === item && styles.filterChipTextActive]}>{item}</Text>
        </TouchableOpacity>
      )}
    />
  );

  if (mode === 'foryou') return <ForYouHome navigation={navigation} onBrowse={() => setMode('browse')} />;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Text style={TYPOGRAPHY.h2}>Explore</Text>
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            {filter === 'Challenges' && (
              <TouchableOpacity onPress={() => navigation.navigate('ChallengesLeaderboard')}>
                <Ionicons name="trophy" size={22} color={COLORS.gold} />
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={() => setMode('foryou')} accessibilityLabel="Back to For You">
              <Ionicons name="play-circle" size={24} color={COLORS.primary} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => { setSearchOpen((v) => !v); if (searchOpen) setSearchQuery(''); }}>
              <Ionicons name={searchOpen ? 'close' : 'search'} size={22} color={COLORS.text} />
            </TouchableOpacity>
          </View>
        </View>
        <Text style={styles.subtitle}>
          What's possible for you — posts, challenges, videos, live streams and mini apps, each ranked by what's moving, all in one stream.
        </Text>
        {searchOpen && (
          <View style={styles.searchBar}>
            <Ionicons name="search" size={16} color={COLORS.textMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search this list…"
              placeholderTextColor={COLORS.textMuted}
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoFocus
              autoCapitalize="none"
            />
          </View>
        )}
      </View>

      {filterChips}

      {filter === 'Challenges' ? (
        <>
          <View style={styles.challengeSubTabRow}>
            <TouchableOpacity
              style={[styles.challengeSubTab, challengeSubTab === 'feed' && styles.challengeSubTabActive]}
              onPress={() => setChallengeSubTab('feed')}
            >
              <Ionicons name="play" size={14} color={challengeSubTab === 'feed' ? '#fff' : COLORS.textMuted} />
              <Text style={[styles.challengeSubTabText, challengeSubTab === 'feed' && styles.challengeSubTabTextActive]}>
                For You
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.challengeSubTab, challengeSubTab === 'browse' && styles.challengeSubTabActive]}
              onPress={() => setChallengeSubTab('browse')}
            >
              <Ionicons name="grid" size={14} color={challengeSubTab === 'browse' ? '#fff' : COLORS.textMuted} />
              <Text style={[styles.challengeSubTabText, challengeSubTab === 'browse' && styles.challengeSubTabTextActive]}>
                Browse
              </Text>
            </TouchableOpacity>
          </View>

          {challengeSubTab === 'feed' ? (
            <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 14, paddingTop: 40 }}>
              <LinearGradient colors={['#8B5CF6', '#6366F1']} style={{ width: 72, height: 72, borderRadius: 36, justifyContent: 'center', alignItems: 'center' }}>
                <Ionicons name="play-circle" size={40} color="#fff" />
              </LinearGradient>
              <Text style={{ color: COLORS.text, fontSize: 17, fontWeight: '800' }}>For You Feed</Text>
              <Text style={{ color: COLORS.textMuted, fontSize: 13, textAlign: 'center', paddingHorizontal: 32 }}>Infinite scroll through challenge entries from your area and beyond</Text>
              <TouchableOpacity style={{ backgroundColor: COLORS.primary, borderRadius: 14, paddingHorizontal: 28, paddingVertical: 13 }} onPress={() => navigation.navigate('ChallengesFeed')}>
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>Open Feed</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <FlatList
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.categoryChipsScroll}
                data={[{ key: null, label: 'All' }, ...CHALLENGE_CATEGORIES.map((c) => ({ key: c, label: c.charAt(0) + c.slice(1).toLowerCase() }))]}
                keyExtractor={(item) => item.key ?? 'all'}
                contentContainerStyle={styles.categoryRow}
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={[styles.categoryChip, challengeCategory === item.key && styles.categoryChipActive]}
                    onPress={() => setChallengeCategory(item.key)}
                  >
                    <Text style={[styles.categoryChipText, challengeCategory === item.key && styles.categoryChipTextActive]}>
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                )}
              />
              <FlatList
                data={visibleChallenges}
                keyExtractor={(item) => item.id}
                renderItem={({ item }) => (
                  <ChallengeCard challenge={item} onPress={() => navigation.navigate('ChallengeDetail', { challengeId: item.id })} />
                )}
                numColumns={2}
                columnWrapperStyle={{ justifyContent: 'space-between' }}
                contentContainerStyle={styles.listContent}
                showsVerticalScrollIndicator={false}
                refreshing={loading}
                onRefresh={fetchChallenges}
                ref={challengesListRef}
                onEndReached={loadMoreChallenges}
                onEndReachedThreshold={2.5}
                ListFooterComponent={
                  challengesLoadingMore ? (
                    <View style={styles.loadMoreFooter}>
                      <ActivityIndicator color={COLORS.primary} />
                      <Text style={styles.loadMoreFooterText}>Loading more…</Text>
                    </View>
                  ) : null
                }
                ListEmptyComponent={
                  !loading ? (
                    <View style={styles.emptyState}>
                      <Ionicons name="trophy-outline" size={48} color={COLORS.textMuted} />
                      <Text style={styles.emptyText}>No active challenges right now — check back soon!</Text>
                    </View>
                  ) : null
                }
              />
            </>
          )}
        </>
      ) : filter === 'Posts' ? (
        <FlatList
          key="posts-flatlist"
          ref={listRef}
          data={visiblePosts}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => renderPost(item)}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshing={loading}
          onRefresh={fetchFeed}
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={{ itemVisiblePercentThreshold: 60, minimumViewTime: 500 }}
          onEndReached={loadMorePosts}
          onEndReachedThreshold={2.5}
          initialNumToRender={6}
          maxToRenderPerBatch={6}
          windowSize={7}
          removeClippedSubviews
          ListHeaderComponent={
            <>
              <View style={styles.feedModeRow}>
                <TouchableOpacity
                  style={[styles.feedModeTab, feedMode === 'forYou' && styles.feedModeTabActive]}
                  onPress={() => setFeedMode('forYou')}
                >
                  <Text style={[styles.feedModeText, feedMode === 'forYou' && styles.feedModeTextActive]}>For You</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.feedModeTab, feedMode === 'following' && styles.feedModeTabActive]}
                  onPress={() => setFeedMode('following')}
                >
                  <Text style={[styles.feedModeText, feedMode === 'following' && styles.feedModeTextActive]}>Following</Text>
                </TouchableOpacity>
              </View>
              {newPostCount > 0 && (
                <TouchableOpacity style={styles.newPostsBanner} activeOpacity={0.85} onPress={refreshWithNewPosts}>
                  <Ionicons name="arrow-up" size={14} color="#fff" />
                  <Text style={styles.newPostsBannerText}>
                    {newPostCount === 1 ? '1 new post' : `${newPostCount} new posts`}
                  </Text>
                </TouchableOpacity>
              )}
            </>
          }
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.loadMoreFooter}>
                <ActivityIndicator color={COLORS.primary} />
                <Text style={styles.loadMoreFooterText}>Loading more…</Text>
              </View>
            ) : null
          }
          ListEmptyComponent={
            !loading ? (
              <View style={styles.emptyState}>
                <Ionicons name="newspaper-outline" size={48} color={COLORS.textMuted} />
                <Text style={styles.emptyText}>
                  {feedMode === 'following'
                    ? "You're not following anyone yet. Follow people to see their posts here."
                    : 'No posts yet. Be the first to share!'}
                </Text>
              </View>
            ) : null
          }
        />
      ) : filter === 'Live' ? (
        <FlatList
          key="live-flatlist"
          data={visibleLive}
          keyExtractor={(item) => item.id}
          numColumns={2}
          columnWrapperStyle={styles.miniAppGridRow}
          renderItem={({ item }) => (
            <LiveStreamCard
              stream={item}
              size="grid"
              onPress={(s) => enterLiveStream(s, user?.userId, navigation, liveRooms)}
            />
          )}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshing={liveRoomsLoading}
          onRefresh={fetchLiveRoomsForExplore}
          ListEmptyComponent={
            !liveRoomsLoading ? (
              <View style={styles.emptyState}>
                <Ionicons name="radio-outline" size={48} color={COLORS.textMuted} />
                <Text style={styles.emptyText}>Nothing live right now — check back soon.</Text>
              </View>
            ) : null
          }
        />
      ) : filter === 'Mini Apps' ? (
        <FlatList
          key="miniapps-flatlist"
          data={visibleApps}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => renderMiniAppCard(item)}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Ionicons name="apps-outline" size={48} color={COLORS.textMuted} />
              <Text style={styles.emptyText}>You've already got everything installed — nice.</Text>
            </View>
          }
        />
      ) : (
        <FlatList
          key="all-flatlist"
          data={allStream}
          keyExtractor={(item) => item.key}
          renderItem={renderStreamItem}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshing={trendingLoading}
          onRefresh={fetchTrending}
          ref={allListRef}
          onEndReached={loadMoreAll}
          onEndReachedThreshold={2.5}
          ListFooterComponent={
            allLoadingMore ? (
              <View style={styles.loadMoreFooter}>
                <ActivityIndicator color={COLORS.primary} />
                <Text style={styles.loadMoreFooterText}>Loading more…</Text>
              </View>
            ) : null
          }
          ListHeaderComponent={
            !searchLower ? (
              <View>
                <View style={styles.trendsHeaderRow}>
                  <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: '800' }}>✨ Trends</Text>
                  <TouchableOpacity style={styles.uploadTrendBtn} activeOpacity={0.85} onPress={() => uploadTrend()}>
                    <Ionicons name="add" size={16} color={COLORS.surface} />
                    <Text style={styles.uploadTrendBtnText}>Upload</Text>
                  </TouchableOpacity>
                </View>
                {!!trending?.trendLabels.length && (
                  <FlatList
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.trendChipsScroll}
                    data={trending.trendLabels}
                    keyExtractor={(item) => item.label}
                    contentContainerStyle={{ gap: 8, alignItems: 'center' }}
                    renderItem={({ item }) => (
                      <TouchableOpacity style={styles.trendChip} activeOpacity={0.8} onPress={() => uploadTrend(item.label)}>
                        <Text style={styles.trendChipText}>#{item.label}</Text>
                        <Text style={styles.trendChipCount}>{item.count}</Text>
                      </TouchableOpacity>
                    )}
                  />
                )}
                {trending?.trends.length ? (
                  <FlatList
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.trendCardsScroll}
                    data={trending.trends}
                    keyExtractor={(item) => item.id}
                    contentContainerStyle={{ gap: 12 }}
                    renderItem={({ item }) => (
                      <TouchableOpacity style={styles.trendCard} activeOpacity={0.85} onPress={() => openTrendStory(item)}>
                        {item.mediaUrl ? (
                          <CachedImage source={{ uri: item.mediaUrl }} style={styles.trendCardImage} contentFit="cover" />
                        ) : (
                          <View style={[styles.trendCardImage, styles.trendCardImageFallback]}>
                            <Text numberOfLines={4} style={styles.trendCardFallbackText}>{item.textContent || '✨'}</Text>
                          </View>
                        )}
                        <View style={styles.trendCardLabelChip}>
                          <Text style={styles.trendCardLabelText}>#{item.label}</Text>
                        </View>
                        <Text style={styles.trendCardAuthor} numberOfLines={1}>{item.author?.displayName || item.author?.username}</Text>
                      </TouchableOpacity>
                    )}
                  />
                ) : (
                  !trendingLoading && (
                    <TouchableOpacity style={styles.trendEmptyRow} activeOpacity={0.85} onPress={() => uploadTrend()}>
                      <Ionicons name="sparkles-outline" size={18} color={COLORS.textMuted} />
                      <Text style={styles.trendEmptyText}>No trends yet — be the first to post an OOTD, FOTD, or your own.</Text>
                    </TouchableOpacity>
                  )
                )}
              </View>
            ) : null
          }
          ListEmptyComponent={
            !trendingLoading ? (
              <View style={styles.emptyState}>
                <Ionicons name="sparkles-outline" size={48} color={COLORS.textMuted} />
                <Text style={styles.emptyText}>Nothing has momentum yet — check back soon.</Text>
              </View>
            ) : null
          }
        />
      )}

      {filter !== 'Mini Apps' ? (
        <TouchableOpacity
          style={[styles.fab, { bottom: insets.bottom + 76 }]}
          activeOpacity={0.8}
          onPress={() => setCreateSheetOpen(true)}
        >
          <Ionicons name="add" size={30} color={COLORS.surface} />
        </TouchableOpacity>
      ) : null}

      <Modal
        visible={createSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCreateSheetOpen(false)}
      >
        <TouchableOpacity style={styles.sheetBackdrop} activeOpacity={1} onPress={() => setCreateSheetOpen(false)}>
          <TouchableOpacity activeOpacity={1} style={styles.sheetCard} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Create</Text>
            {[
              { icon: 'create-outline', color: '#6366F1', label: 'Post', hint: 'Text, photos or a short video', onPress: () => navigation.navigate('CreatePost') },
              { icon: 'play-circle-outline', color: '#EF4444', label: 'Long Video', hint: 'Upload to Discovery — over 45 seconds', onPress: () => navigation.navigate('VideoUpload') },
              { icon: 'sparkles-outline', color: '#EC4899', label: 'Trend / Story', hint: '24-hour story, tag it to a trend', onPress: () => uploadTrend() },
              { icon: 'mic-outline', color: '#8B5CF6', label: 'Sync', hint: 'Pick a song and perform to it', onPress: () => navigation.navigate('CreateLipSync') },
              { icon: 'videocam-outline', color: '#EC4899', label: 'Create', hint: 'Record or edit a video with music, text & effects', onPress: () => navigation.navigate('CreateHub') },
              { icon: 'radio-outline', color: '#F43F5E', label: 'Go Live', hint: 'Start a live stream right now', onPress: () => navigation.navigate('GoLive') },
              { icon: 'trophy-outline', color: '#F59E0B', label: 'Enter a Challenge', hint: 'Pick a challenge to submit an entry', onPress: () => { setFilter('Challenges'); setChallengeSubTab('browse'); } },
            ].map((opt) => (
              <TouchableOpacity
                key={opt.label}
                style={styles.sheetRow}
                activeOpacity={0.7}
                onPress={() => { setCreateSheetOpen(false); opt.onPress(); }}
              >
                <View style={[styles.sheetIcon, { backgroundColor: `${opt.color}22` }]}>
                  <Ionicons name={opt.icon as any} size={22} color={opt.color} />
                </View>
                <View style={styles.sheetRowText}>
                  <Text style={styles.sheetRowLabel}>{opt.label}</Text>
                  <Text style={styles.sheetRowHint}>{opt.hint}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
              </TouchableOpacity>
            ))}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}
