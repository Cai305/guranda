import { BadRequestException } from '@nestjs/common';
import { PublicCard, cleanCard, renderCardPage, renderVCard, webAddress } from './business-card.util';

const card: PublicCard = {
  username: 'thandi',
  displayName: 'Thandi <script>alert(1)</script> Nkosi',
  avatarUrl: null,
  bio: 'Cakes; bread, and\nmore',
  headline: 'Baker',
  company: 'Sweet, Co; (Pty)',
  phone: '+27 82 000 0000',
  email: 'thandi@example.com',
  website: 'https://example.com/',
  location: 'Soweto',
  links: [{ label: '"Insta"', url: 'https://example.com/?a=1&b=2' }],
  theme: 'paper',
};

describe('business card', () => {
  it('fills in https and refuses anything that is not a web address', () => {
    expect(webAddress('example.com/me', 'Website')).toBe('https://example.com/me');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'ftp://example.com', 'https://user:pw@example.com', 'nonsense']) {
      expect(() => webAddress(bad, 'Website')).toThrow(BadRequestException);
    }
  });

  it('keeps only what was typed, and is private unless switched on', () => {
    const fields = cleanCard({ headline: '  Baker  ', theme: 'nope', isPublic: 'yes', phone: '', links: [{ url: '' }] });
    expect(fields).toMatchObject({ headline: 'Baker', phone: null, email: null, theme: 'violet', isPublic: false, links: [] });
  });

  it('refuses bad phone numbers, emails and too many links', () => {
    expect(() => cleanCard({ phone: 'call me' })).toThrow(BadRequestException);
    expect(() => cleanCard({ email: 'a@b' })).toThrow(BadRequestException);
    expect(() => cleanCard({ links: Array(6).fill({ url: 'example.com' }) })).toThrow(BadRequestException);
  });

  it('never lets what someone typed become markup', () => {
    const html = renderCardPage(card, { card: 'https://x.test/u/thandi', app: 'https://x.test/profile/thandi?uid=1' });
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&quot;Insta&quot;');
    expect(html).toContain('a=1&amp;b=2');
  });

  it('writes a contact file a phone can read', () => {
    const vcf = renderVCard(card, 'https://x.test/u/thandi');
    expect(vcf.startsWith('BEGIN:VCARD\r\n')).toBe(true);
    expect(vcf).toContain('ORG:Sweet\\, Co\\; (Pty)');
    expect(vcf).toContain('TEL;TYPE=CELL:+27 82 000 0000');
    expect(vcf.trim().endsWith('END:VCARD')).toBe(true);
  });
});
