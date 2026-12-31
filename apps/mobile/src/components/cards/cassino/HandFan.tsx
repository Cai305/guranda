import React, { useEffect, useRef } from 'react';
import { Animated, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import CassinoCard, { CARD_SIZES, cardName } from './CassinoCard';
import { NATIVE } from './motion';
import type { Card } from '../../../games/cards/engine';

const LIFT = 22;

function HandCard({ card, left, drop, tilt, selected, onPress, reduced }: {
  card: Card; left: number; drop: number; tilt: number; selected: boolean; onPress?: () => void; reduced: boolean;
}) {
  const lift = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) lift.setValue(selected ? 1 : 0);
    else Animated.spring(lift, { toValue: selected ? 1 : 0, speed: 30, bounciness: 6, useNativeDriver: NATIVE }).start();
  }, [selected, reduced]);
  const translateY = lift.interpolate({ inputRange: [0, 1], outputRange: [drop, drop - LIFT] });
  return (
    <Animated.View style={{ position: 'absolute', left, top: LIFT, transform: [{ translateY }, { rotate: `${tilt}deg` }] }}>
      <TouchableOpacity
        onPress={onPress}
        disabled={!onPress}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={`Play ${cardName(card)}`}
        accessibilityState={{ selected }}
      >
        <CassinoCard card={card} size="hand" glow={selected ? 'picked' : undefined} />
      </TouchableOpacity>
    </Animated.View>
  );
}

/** The player's cards, fanned so that even 13 fit across a phone. */
export default function HandFan({ cards, selectedKey, onSelect, reduced }: {
  cards: Card[]; selectedKey: string | null; onSelect?: (card: Card) => void; reduced: boolean;
}) {
  const { width: screen } = useWindowDimensions();
  const { width: cardWidth, height: cardHeight } = CARD_SIZES.hand;
  const room = Math.min(screen, 520) - 40;
  const step = cards.length > 1 ? Math.min(cardWidth * 0.82, (room - cardWidth) / (cards.length - 1)) : 0;
  const width = cardWidth + step * Math.max(cards.length - 1, 0);
  const middle = (cards.length - 1) / 2;

  return (
    <View style={{ height: cardHeight + LIFT + 14, width, alignSelf: 'center' }}>
      {cards.map((card, i) => {
        const offset = i - middle;
        const key = `${card.suit}${card.rank}`;
        return (
          <HandCard
            key={key}
            card={card}
            left={i * step}
            drop={middle ? (offset / middle) ** 2 * 10 : 0}
            tilt={middle ? (offset / middle) * 8 : 0}
            selected={selectedKey === key}
            onPress={onSelect ? () => onSelect(card) : undefined}
            reduced={reduced}
          />
        );
      })}
    </View>
  );
}
