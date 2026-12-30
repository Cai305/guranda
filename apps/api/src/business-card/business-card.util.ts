import { BadRequestException } from '@nestjs/common';

// What goes on a business card, and how it looks to someone without the app.
// Everything here is shown to strangers, so it is validated on the way in and
// escaped on the way out.

export const CARD_THEMES = {
  violet: { from: '#4C1D95', to: '#7C3AED', text: '#FFFFFF', muted: '#DDD6FE', accent: '#F0ABFC' },
  midnight: { from: '#0B1020', to: '#1E293B', text: '#F8FAFC', muted: '#94A3B8', accent: '#38BDF8' },
  paper: { from: '#FFFDF7', to: '#F1EDE2', text: '#1C1917', muted: '#57534E', accent: '#B45309' },
  emerald: { from: '#064E3B', to: '#047857', text: '#ECFDF5', muted: '#A7F3D0', accent: '#FCD34D' },
  sunset: { from: '#9F1239', to: '#EA580C', text: '#FFFFFF', muted: '#FFE4E6', accent: '#FEF08A' },
} as const;

export type CardTheme = keyof typeof CARD_THEMES;

export interface CardLink {
  label: string;
  url: string;
}

export interface CardFields {
  headline: string | null;
  company: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  location: string | null;
  links: CardLink[];
  theme: CardTheme;
  isPublic: boolean;
}

export interface PublicCard extends Omit<CardFields, 'isPublic'> {
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
}

const MAX_LINKS = 5;

function text(value: unknown, max: number, name: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new BadRequestException(`${name} must be text`);
  // Line breaks and control characters have no place on a card.
  const clean = value.replace(/[\u0000-\u001F\u007F]+/g, ' ').trim();
  if (!clean) return null;
  if (clean.length > max) throw new BadRequestException(`${name} can be at most ${max} characters`);
  return clean;
}

/** A web address, with https:// filled in. Anything but http(s) is refused. */
export function webAddress(value: unknown, name: string): string | null {
  const raw = text(value, 200, name);
  if (!raw) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new BadRequestException(`${name} is not a web address`);
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !url.hostname.includes('.') || url.username || url.password) {
    throw new BadRequestException(`${name} is not a web address`);
  }
  return url.toString();
}

export function cleanCard(body: any): CardFields {
  const email = text(body?.email, 120, 'Email');
  if (email && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email)) throw new BadRequestException('That email address does not look right');
  const phone = text(body?.phone, 30, 'Phone number');
  if (phone && !/^\+?[0-9 ()-]{5,}$/.test(phone)) throw new BadRequestException('A phone number can only have digits, spaces, ( ) - and a leading +');

  const rawLinks = Array.isArray(body?.links) ? body.links : [];
  if (rawLinks.length > MAX_LINKS) throw new BadRequestException(`A card can have at most ${MAX_LINKS} links`);
  const links: CardLink[] = [];
  for (const link of rawLinks) {
    const url = webAddress(link?.url, 'Link');
    if (!url) continue;
    links.push({ url, label: text(link?.label, 30, 'Link name') ?? new URL(url).hostname.replace(/^www\./, '') });
  }

  const theme = Object.prototype.hasOwnProperty.call(CARD_THEMES, body?.theme) ? (body.theme as CardTheme) : 'violet';
  return {
    headline: text(body?.headline, 60, 'Title'),
    company: text(body?.company, 60, 'Company'),
    phone,
    email,
    website: webAddress(body?.website, 'Website'),
    location: text(body?.location, 60, 'Location'),
    links,
    theme,
    isPublic: body?.isPublic === true,
  };
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function vcardValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

/** The contact file a phone's address book opens. */
export function renderVCard(card: PublicCard, cardUrl: string): string {
  const [first, ...rest] = card.displayName.split(/\s+/);
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `N:${vcardValue(rest.join(' '))};${vcardValue(first ?? '')};;;`,
    `FN:${vcardValue(card.displayName)}`,
    card.headline && `TITLE:${vcardValue(card.headline)}`,
    card.company && `ORG:${vcardValue(card.company)}`,
    card.phone && `TEL;TYPE=CELL:${vcardValue(card.phone)}`,
    card.email && `EMAIL;TYPE=INTERNET:${vcardValue(card.email)}`,
    card.website && `URL:${vcardValue(card.website)}`,
    card.location && `ADR;TYPE=WORK:;;;${vcardValue(card.location)};;;`,
    ...card.links.map((l) => `URL:${vcardValue(l.url)}`),
    `NOTE:${vcardValue(`On Guranda as @${card.username}: ${cardUrl}`)}`,
    card.avatarUrl && /^https?:\/\//.test(card.avatarUrl) && `PHOTO;VALUE=URI:${card.avatarUrl}`,
    'END:VCARD',
  ];
  return lines.filter(Boolean).join('\r\n') + '\r\n';
}

const ICONS = {
  phone: 'M6.6 10.8a15 15 0 006.6 6.6l2.2-2.2a1 1 0 011-.25c1.1.37 2.3.57 3.6.57a1 1 0 011 1V20a1 1 0 01-1 1A17 17 0 013 4a1 1 0 011-1h3.5a1 1 0 011 1c0 1.3.2 2.5.57 3.6a1 1 0 01-.25 1z',
  email: 'M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zm8 7L4.6 7.2v.6L12 12.6l7.4-4.8v-.6z',
  web: 'M12 2a10 10 0 100 20 10 10 0 000-20zm6.9 6h-3a15 15 0 00-1.3-3.4A8 8 0 0118.9 8zM12 4c.8 1.2 1.5 2.5 1.9 4h-3.8c.4-1.5 1.1-2.8 1.9-4zM4.3 14a8 8 0 010-4h3.4a16 16 0 000 4zm.8 2h3a15 15 0 001.3 3.4A8 8 0 015.1 16zm3-8h-3a8 8 0 014.3-3.4A15 15 0 008.1 8zM12 20c-.8-1.2-1.5-2.5-1.9-4h3.8c-.4 1.5-1.1 2.8-1.9 4zm2.3-6H9.7a14 14 0 010-4h4.6a14 14 0 010 4zm.3 5.4c.6-1 1-2.2 1.3-3.4h3a8 8 0 01-4.3 3.4zM16.3 14a16 16 0 000-4h3.4a8 8 0 010 4z',
  place: 'M12 2a7 7 0 00-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 00-7-7zm0 9.5A2.5 2.5 0 1112 6.5a2.5 2.5 0 010 5z',
};

const icon = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

/** A self-contained page: no scripts, so it opens instantly from any chat. */
export function renderCardPage(card: PublicCard, urls: { card: string; app: string }): string {
  const t = CARD_THEMES[card.theme];
  const name = escapeHtml(card.displayName);
  const role = [card.headline, card.company].filter(Boolean).join(' · ');
  const summary = escapeHtml(role || card.bio || `@${card.username} on Guranda`);
  const photo = card.avatarUrl && /^https?:\/\//.test(card.avatarUrl) ? escapeHtml(card.avatarUrl) : null;
  const initials = escapeHtml(card.displayName.split(/\s+/).slice(0, 2).map((w) => [...w][0] ?? '').join('').toUpperCase());

  const row = (href: string | null, d: string, value: string) =>
    href
      ? `<a class="row" href="${escapeHtml(href)}" rel="noopener nofollow">${icon(d)}<span>${escapeHtml(value)}</span></a>`
      : `<div class="row">${icon(d)}<span>${escapeHtml(value)}</span></div>`;
  const shortAddress = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  const rows = [
    card.phone && row(`tel:${card.phone.replace(/[^+0-9]/g, '')}`, ICONS.phone, card.phone),
    card.email && row(`mailto:${card.email}`, ICONS.email, card.email),
    card.website && row(card.website, ICONS.web, shortAddress(card.website)),
    card.location && row(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(card.location)}`, ICONS.place, card.location),
  ].filter(Boolean).join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name} — Guranda</title>
<meta name="description" content="${summary}">
<meta property="og:type" content="profile">
<meta property="og:site_name" content="Guranda">
<meta property="og:title" content="${name}">
<meta property="og:description" content="${summary}">
<meta property="og:url" content="${escapeHtml(urls.card)}">
${photo ? `<meta property="og:image" content="${photo}">` : ''}
<meta name="twitter:card" content="summary">
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{min-height:100vh;background:#07070C;color:#F4F4F6;font:16px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;display:flex;justify-content:center;padding:24px 16px 40px}
main{width:100%;max-width:400px;display:flex;flex-direction:column;gap:14px}
.card{border-radius:22px;padding:22px;background:linear-gradient(135deg,${t.from},${t.to});color:${t.text};box-shadow:0 18px 44px rgba(0,0,0,.45)}
.who{display:flex;gap:14px;align-items:center}
.photo{width:76px;height:76px;border-radius:50%;object-fit:cover;border:3px solid ${t.accent};flex:none;display:flex;align-items:center;justify-content:center;font-size:26px;font-weight:800}
h1{font-size:23px;line-height:1.2;overflow-wrap:anywhere}
.role{color:${t.muted};font-size:14px;margin-top:3px}
.handle{color:${t.accent};font-size:13px;font-weight:700;margin-top:3px}
.bio{color:${t.muted};font-size:14px;margin-top:14px;overflow-wrap:anywhere}
.rows{margin-top:16px;border-top:1px solid color-mix(in srgb, ${t.text} 22%, transparent);padding-top:8px}
.row{display:flex;gap:12px;align-items:center;padding:8px 0;color:inherit;text-decoration:none;font-size:15px}
.row span{overflow-wrap:anywhere;min-width:0}
.row svg{width:18px;height:18px;flex:none;fill:${t.accent}}
.btn{display:block;text-align:center;padding:14px;border-radius:14px;font-weight:700;text-decoration:none;color:#F4F4F6;border:1px solid #2A2A37;background:#13131C;overflow-wrap:anywhere}
.btn.main{background:#8B5CF6;border-color:#8B5CF6;color:#fff}
.btn:active{transform:scale(.98)}
.foot{text-align:center;color:#8B8B9A;font-size:13px}
.foot a{color:#C4B5FD}
</style>
</head>
<body>
<main>
<section class="card">
<div class="who">
${photo ? `<img class="photo" src="${photo}" alt="">` : `<div class="photo">${initials}</div>`}
<div><h1>${name}</h1>${role ? `<p class="role">${escapeHtml(role)}</p>` : ''}<p class="handle">@${escapeHtml(card.username)}</p></div>
</div>
${card.bio ? `<p class="bio">${escapeHtml(card.bio)}</p>` : ''}
${rows ? `<div class="rows">${rows}</div>` : ''}
</section>
<a class="btn main" href="${escapeHtml(urls.card)}/contact.vcf">Save contact</a>
${card.links.map((l) => `<a class="btn" href="${escapeHtml(l.url)}" rel="noopener nofollow">${escapeHtml(l.label)}</a>`).join('\n')}
<a class="btn" href="${escapeHtml(urls.app)}">Message me on Guranda</a>
<p class="foot">Get your own card on <a href="${escapeHtml(new URL(urls.app).origin)}">Guranda</a></p>
</main>
</body>
</html>`;
}

export function renderMissingPage(appUrl: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Card not available — Guranda</title><style>body{min-height:100vh;margin:0;display:flex;flex-direction:column;gap:12px;align-items:center;justify-content:center;background:#07070C;color:#F4F4F6;font:16px system-ui,sans-serif;text-align:center;padding:24px}a{color:#C4B5FD}</style></head><body><h1>This card isn't available</h1><p>It may be private, or the link may be mistyped.</p><a href="${escapeHtml(appUrl)}">Open Guranda</a></body></html>`;
}
