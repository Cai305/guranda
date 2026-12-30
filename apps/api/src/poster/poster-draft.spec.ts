import { readFileSync } from 'fs';
import { join } from 'path';
import * as ts from 'typescript';
import { POSTER_CATALOG } from './poster-catalog';
import { posterDraft } from './poster-draft';

/** The templates the app really draws. */
function appTemplates(): any[] {
  const file = join(__dirname, '../../../mobile/src/screens/editor/posterTemplates.ts');
  const js = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  const module = { exports: {} as any };
  new Function('exports', 'require', 'module', js)(module.exports, () => ({}), module);
  return module.exports.POSTER_TEMPLATES;
}

describe('poster drafts', () => {
  it('knows the same templates and lines as the app', () => {
    expect(POSTER_CATALOG).toEqual(
      appTemplates().map((t) => ({ id: t.id, category: t.category, slots: t.texts.map((x: any) => x.text) })),
    );
  });

  it('keeps one line per slot and drops the extras', () => {
    const draft = posterDraft({ templateId: 'birthday-classic', texts: ['HAPPY 30TH', 'Thandi', 'ignored'] });
    expect(draft).toEqual({ templateId: 'birthday-classic', texts: ['HAPPY 30TH', 'Thandi'], aspect: 'portrait' });
  });

  it('falls back to a template that exists', () => {
    const event = { id: 'e1', title: 'Jazz', category: 'Festival', venue: 'Park', city: 'Joburg', startsAt: '2027-02-01T18:00:00Z' };
    expect(posterDraft({ templateId: 'nope', aspect: 'huge' }, event)).toEqual({
      templateId: 'event-invited',
      aspect: 'portrait',
      event,
    });
  });
});
