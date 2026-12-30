import { fetchApi } from '../utils/api';

// Client for /business-cards. The public page and contact file live at
// `card.url`, so anyone can open them without the app.

export type CardTheme = 'violet' | 'midnight' | 'paper' | 'emerald' | 'sunset';

// Kept in step with apps/api/src/business-card/business-card.util.ts.
export const CARD_THEMES: Record<CardTheme, { name: string; from: string; to: string; text: string; muted: string; accent: string }> = {
  violet: { name: 'Violet', from: '#4C1D95', to: '#7C3AED', text: '#FFFFFF', muted: '#DDD6FE', accent: '#F0ABFC' },
  midnight: { name: 'Midnight', from: '#0B1020', to: '#1E293B', text: '#F8FAFC', muted: '#94A3B8', accent: '#38BDF8' },
  paper: { name: 'Paper', from: '#FFFDF7', to: '#F1EDE2', text: '#1C1917', muted: '#57534E', accent: '#B45309' },
  emerald: { name: 'Emerald', from: '#064E3B', to: '#047857', text: '#ECFDF5', muted: '#A7F3D0', accent: '#FCD34D' },
  sunset: { name: 'Sunset', from: '#9F1239', to: '#EA580C', text: '#FFFFFF', muted: '#FFE4E6', accent: '#FEF08A' },
};

export interface CardLink {
  label: string;
  url: string;
}

export interface CardDetails {
  headline: string | null;
  company: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  location: string | null;
  links: CardLink[];
  theme: CardTheme;
}

export interface BusinessCard extends CardDetails {
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  url: string;
}

export interface MyBusinessCard extends BusinessCard {
  isPublic: boolean;
  views: number;
}

// The card changes when its owner edits it, so never serve a cached copy.
const fresh = (endpoint: string, init: RequestInit = {}) =>
  fetchApi(endpoint, { ...init, headers: { ...((init.headers as Record<string, string>) || {}), 'Cache-Control': 'no-cache' } });

async function read<T>(res: Response, fallback: string): Promise<T> {
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error((typeof body?.message === 'string' && body.message) || fallback);
  return body as T;
}

export const getMyCard = async () => read<MyBusinessCard>(await fresh('/business-cards/me'), "Couldn't load your card.");

export const saveMyCard = async (card: CardDetails & { isPublic: boolean }) =>
  read<MyBusinessCard>(await fresh('/business-cards/me', { method: 'PUT', body: JSON.stringify(card) }), "Couldn't save your card.");

export const getCard = async (username: string) =>
  read<BusinessCard>(await fresh(`/business-cards/${encodeURIComponent(username)}`), 'This card is not available.');
