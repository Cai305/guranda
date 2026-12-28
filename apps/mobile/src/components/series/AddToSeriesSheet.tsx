import React, { useEffect, useState } from 'react';
import { View, Text, Modal, TouchableOpacity, ScrollView, ActivityIndicator, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SeriesCard, SeriesItemRef, getMySeries, addToSeries, modeLabel } from '../../data/seriesApi';

// A small bottom sheet: pick one of your series and the video or post goes
// into it as its next part. Also offers "New series" with this item already
// picked. Used from the feed, and anywhere else a creator's own item shows.

export default function AddToSeriesSheet({
  visible, item, onClose, onCreateNew, onAdded,
}: {
  visible: boolean;
  item: SeriesItemRef;
  onClose: () => void;
  onCreateNew: () => void;
  onAdded?: (series: SeriesCard) => void;
}) {
  const [list, setList] = useState<SeriesCard[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [doneId, setDoneId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) return;
    setList(null); setDoneId(null); setError('');
    getMySeries().then(setList).catch((e) => { setList([]); setError(e?.message || 'Could not load your series.'); });
  }, [visible]);

  const add = async (s: SeriesCard) => {
    if (busyId) return;
    setBusyId(s.id); setError('');
    try {
      await addToSeries(s.id, [item]);
      setDoneId(s.id);
      onAdded?.(s);
      setTimeout(onClose, 700);
    } catch (e: any) {
      setError(e?.message || 'Could not add it.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }} onPress={onClose}>
        <Pressable style={{ backgroundColor: '#14141c', borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, paddingBottom: 28, maxHeight: '70%' }} onPress={() => {}}>
          <Text accessibilityRole="header" style={{ color: '#fff', fontSize: 18, fontWeight: '800', marginBottom: 12 }}>Add to a series</Text>
          {list === null ? (
            <ActivityIndicator color="#fff" style={{ marginVertical: 24 }} />
          ) : (
            <ScrollView>
              {list.map((s) => (
                <TouchableOpacity
                  key={s.id}
                  onPress={() => add(s)}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={`Add to ${s.title}`}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)' }}
                >
                  <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(139,92,246,0.25)', alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name={s.mode === 'SERIAL' ? 'layers' : 'albums'} size={18} color="#c4b5fd" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ color: '#fff', fontSize: 15, fontWeight: '700' }}>{s.title}</Text>
                    <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12.5 }}>{modeLabel(s.mode)} · {s.count} {s.count === 1 ? 'part' : 'parts'}</Text>
                  </View>
                  {busyId === s.id ? <ActivityIndicator color="#fff" /> : doneId === s.id ? <Ionicons name="checkmark-circle" size={22} color="#34d399" /> : <Ionicons name="add-circle-outline" size={22} color="#fff" />}
                </TouchableOpacity>
              ))}
              {list.length === 0 && !error && (
                <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 14, lineHeight: 20, paddingVertical: 10 }}>You have no series yet. Start one with this as the first part.</Text>
              )}
            </ScrollView>
          )}
          {!!error && <Text style={{ color: '#f87171', fontSize: 13, marginTop: 8 }}>{error}</Text>}
          <TouchableOpacity
            onPress={onCreateNew}
            accessibilityRole="button"
            style={{ marginTop: 14, height: 48, borderRadius: 24, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 }}
          >
            <Ionicons name="add" size={18} color="#111" />
            <Text style={{ color: '#111', fontSize: 15, fontWeight: '800' }}>New series</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
