import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, ScrollView, TouchableOpacity, KeyboardAvoidingView, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { ScreenShell, BigButton, Card, Label, Toggle } from '../platform/kit';
import {
  SeriesDetail, SeriesItemRef, SeriesMode, PickerContent, getSeries, getPickerContent, createSeries, updateSeries, addToSeries,
} from '../../data/seriesApi';
import { Thumb, fmtDuration } from './kit';

// Make a series, or change one. Two kinds:
//  - Series: parts in an order you choose ("Part 2 of 5").
//  - Collection: related pieces with no order; give it a tag and your new
//    videos with that tag join by themselves.

const MODES: { key: SeriesMode; title: string; text: string; icon: string }[] = [
  { key: 'SERIAL', title: 'Series', text: 'Parts watched in order, like episodes.', icon: 'layers' },
  { key: 'COLLECTION', title: 'Collection', text: 'Related pieces, no set order. Can grow by itself.', icon: 'albums' },
];

export default function SeriesEditScreen({ navigation, route }: any) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const editId: string | undefined = route?.params?.seriesId;

  const [existing, setExisting] = useState<SeriesDetail | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [mode, setMode] = useState<SeriesMode>('SERIAL');
  const [autoTag, setAutoTag] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [picked, setPicked] = useState<SeriesItemRef[]>(() => (route?.params?.preselect ? [route.params.preselect as SeriesItemRef] : []));
  const [content, setContent] = useState<PickerContent | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    getPickerContent().then(setContent).catch(() => setContent({ videos: [], posts: [] }));
  }, []);

  useEffect(() => {
    if (!editId) return;
    getSeries(editId).then((s) => {
      setExisting(s);
      setTitle(s.title);
      setDescription(s.description);
      setMode(s.mode);
      setAutoTag(s.autoTag ?? '');
      setIsPublic(s.isPublic);
    }).catch((e) => setError(e?.message || 'Could not open this series.'));
  }, [editId]);

  // What is already in it (editing) is not offered again.
  const inside = useMemo(() => {
    const set = new Set<string>();
    existing?.items.forEach((i) => set.add(`${i.type}:${i.type === 'VIDEO' ? i.video?.id : i.post?.id}`));
    return set;
  }, [existing]);

  const tagIdeas = useMemo(() => {
    const count = new Map<string, number>();
    content?.videos.forEach((v) => v.tags.forEach((t) => count.set(t, (count.get(t) ?? 0) + 1)));
    return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([t]) => t);
  }, [content]);

  const toggle = useCallback((ref: SeriesItemRef) => {
    setPicked((cur) => (cur.some((r) => r.type === ref.type && r.id === ref.id) ? cur.filter((r) => !(r.type === ref.type && r.id === ref.id)) : [...cur, ref]));
  }, []);
  const orderOf = (type: 'VIDEO' | 'POST', id: string) => picked.findIndex((r) => r.type === type && r.id === id);

  const canSave = title.trim().length >= 2;

  const save = async () => {
    if (!canSave || saving) return;
    setSaving(true);
    setError('');
    try {
      const base = { title: title.trim(), description: description.trim(), mode, autoTag: mode === 'COLLECTION' ? autoTag.trim() || null : null, isPublic };
      if (editId) {
        await updateSeries(editId, base);
        if (picked.length) await addToSeries(editId, picked);
        navigation.goBack();
      } else {
        const created = await createSeries({ ...base, items: picked });
        navigation.replace('SeriesDetail', { seriesId: created.id });
      }
    } catch (e: any) {
      setError(e?.message || 'Could not save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const Pick = ({ type, id, thumb, titleText, sub, icon }: { type: 'VIDEO' | 'POST'; id: string; thumb?: string | null; titleText: string; sub: string; icon: string }) => {
    const at = orderOf(type, id);
    const on = at >= 0;
    return (
      <TouchableOpacity
        onPress={() => toggle({ type, id })}
        activeOpacity={0.8}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on }}
        accessibilityLabel={`${titleText}. ${sub}`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 14, backgroundColor: on ? COLORS.primary + '22' : COLORS.glass, borderWidth: 1, borderColor: on ? COLORS.primary : COLORS.glassBorder }}
      >
        <Thumb uri={thumb} width={76} height={50} radius={9} icon={icon} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={2} style={{ color: COLORS.text, fontSize: 14, fontWeight: '700' }}>{titleText}</Text>
          <Text numberOfLines={1} style={{ color: COLORS.textMuted, fontSize: 12, marginTop: 2 }}>{sub}</Text>
        </View>
        <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? COLORS.primary : 'transparent', borderWidth: on ? 0 : 2, borderColor: COLORS.textMuted }}>
          {on ? (mode === 'SERIAL' ? <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>{existing ? existing.count + at + 1 : at + 1}</Text> : <Ionicons name="checkmark" size={16} color="#fff" />) : null}
        </View>
      </TouchableOpacity>
    );
  };

  const videos = (content?.videos ?? []).filter((v) => !inside.has(`VIDEO:${v.id}`));
  const posts = (content?.posts ?? []).filter((p) => !inside.has(`POST:${p.id}`));

  return (
    <ScreenShell title={editId ? 'Edit series' : 'New series'} onBack={() => navigation.goBack()}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60, gap: 20 }} keyboardShouldPersistTaps="handled">
          <View style={{ gap: 8 }}>
            <Label>Name</Label>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. Cooking basics"
              placeholderTextColor={COLORS.textMuted}
              maxLength={80}
              accessibilityLabel="Series name"
              style={{ height: 52, borderRadius: 14, paddingHorizontal: 16, fontSize: 17, fontWeight: '600', color: COLORS.text, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.glassBorder }}
            />
            <TextInput
              value={description}
              onChangeText={setDescription}
              placeholder="What is it about? (optional)"
              placeholderTextColor={COLORS.textMuted}
              maxLength={300}
              multiline
              accessibilityLabel="Description"
              style={{ minHeight: 72, borderRadius: 14, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 14, fontSize: 15, color: COLORS.text, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.glassBorder, textAlignVertical: 'top' }}
            />
          </View>

          <View style={{ gap: 8 }}>
            <Label>Kind</Label>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {MODES.map((m) => {
                const on = mode === m.key;
                return (
                  <TouchableOpacity
                    key={m.key}
                    onPress={() => setMode(m.key)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    activeOpacity={0.85}
                    style={{ flex: 1, padding: 14, borderRadius: 16, gap: 6, backgroundColor: on ? COLORS.primary + '22' : COLORS.glass, borderWidth: 2, borderColor: on ? COLORS.primary : COLORS.glassBorder }}
                  >
                    <Ionicons name={m.icon as any} size={22} color={on ? COLORS.primary : COLORS.textMuted} />
                    <Text style={{ color: COLORS.text, fontSize: 16, fontWeight: '800' }}>{m.title}</Text>
                    <Text style={{ color: COLORS.textMuted, fontSize: 12.5, lineHeight: 17 }}>{m.text}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {mode === 'COLLECTION' && (
            <View style={{ gap: 8 }}>
              <Label>Grow by tag (optional)</Label>
              <TextInput
                value={autoTag}
                onChangeText={setAutoTag}
                placeholder="e.g. cooking"
                placeholderTextColor={COLORS.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={30}
                accessibilityLabel="Tag to grow by"
                style={{ height: 48, borderRadius: 14, paddingHorizontal: 16, fontSize: 16, color: COLORS.text, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.glassBorder }}
              />
              {tagIdeas.length > 0 && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {tagIdeas.map((t) => (
                    <TouchableOpacity key={t} onPress={() => setAutoTag(t)} style={{ paddingHorizontal: 12, height: 34, borderRadius: 17, justifyContent: 'center', backgroundColor: autoTag.replace(/^#/, '').toLowerCase() === t ? COLORS.primary : COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder }}>
                      <Text style={{ color: autoTag.replace(/^#/, '').toLowerCase() === t ? '#fff' : COLORS.text, fontWeight: '700', fontSize: 13 }}>#{t}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
              <Text style={{ color: COLORS.textMuted, fontSize: 12.5, lineHeight: 18 }}>
                Every video you upload with this tag joins the collection on its own, so it never needs editing.
              </Text>
            </View>
          )}

          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: '700' }}>{isPublic ? 'Anyone can find it' : 'Only you can see it'}</Text>
              <Text style={{ color: COLORS.textMuted, fontSize: 12.5, marginTop: 2 }}>
                {isPublic ? 'It shows in Series and on your videos.' : 'Keep it private while you build it.'}
              </Text>
            </View>
            <Toggle value={isPublic} onChange={setIsPublic} />
          </Card>

          <View style={{ gap: 10 }}>
            <Label>{editId ? 'Add more' : 'Add content'}{picked.length ? ` · ${picked.length} picked` : ''}</Label>
            {mode === 'SERIAL' && picked.length > 1 && (
              <Text style={{ color: COLORS.textMuted, fontSize: 12.5 }}>Parts follow the order you tap them in. You can reorder later.</Text>
            )}
            {!content ? (
              <Text style={{ color: COLORS.textMuted }}>Loading your content…</Text>
            ) : videos.length + posts.length === 0 ? (
              <Card><Text style={{ color: COLORS.textMuted, fontSize: 14, lineHeight: 20 }}>
                {editId ? 'Everything you have posted is already in this series.' : 'You have not posted any videos or posts yet. You can make the series now and add content later.'}
              </Text></Card>
            ) : (
              <>
                {videos.length > 0 && <Text style={{ color: COLORS.text, fontSize: 14, fontWeight: '800', marginTop: 4 }}>Videos</Text>}
                {videos.map((v) => (
                  <Pick key={v.id} type="VIDEO" id={v.id} thumb={v.thumbnailUrl} titleText={v.title} sub={`Video · ${fmtDuration(v.duration)}`} icon="film" />
                ))}
                {posts.length > 0 && <Text style={{ color: COLORS.text, fontSize: 14, fontWeight: '800', marginTop: 8 }}>Photos and short videos</Text>}
                {posts.map((p) => {
                  const m = p.media?.[0];
                  return (
                    <Pick
                      key={p.id}
                      type="POST"
                      id={p.id}
                      thumb={m?.thumbnailUrl ?? (m?.type === 'IMAGE' ? m.url : null)}
                      titleText={p.content || (m ? (m.type === 'VIDEO' ? 'Short video' : 'Photo') : 'Post')}
                      sub={m ? (m.type === 'VIDEO' ? 'Short video' : 'Photo') : 'Post'}
                      icon={m?.type === 'VIDEO' ? 'videocam' : 'image'}
                    />
                  );
                })}
              </>
            )}
          </View>

          {!!error && <Text style={{ color: '#f87171', fontSize: 14 }}>{error}</Text>}
          <BigButton label={editId ? 'Save changes' : 'Create series'} icon="checkmark" disabled={!canSave} busy={saving} onPress={save} />
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenShell>
  );
}
