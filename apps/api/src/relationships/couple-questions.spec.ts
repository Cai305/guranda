import { anniversaryInfo, DAILY_QUESTIONS, localDay, questionFor } from './couple-questions';

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('daily question', () => {
  it('is the same all day for a couple and moves on tomorrow', () => {
    const today = questionFor('abc', day('2026-12-30'));
    expect(questionFor('abc', day('2026-12-30'))).toBe(today);
    expect(questionFor('abc', day('2026-12-31'))).not.toBe(today);
    expect(DAILY_QUESTIONS).toContain(today);
  });

  it('starts a new day at midnight in South Africa, not in London', () => {
    expect(localDay(new Date('2026-12-30T21:59:00Z'))).toEqual(day('2026-12-30'));
    expect(localDay(new Date('2026-12-30T22:00:00Z'))).toEqual(day('2026-12-31'));
  });
});

describe('anniversary', () => {
  it('counts days together and the days to the next one', () => {
    expect(anniversaryInfo(day('2025-01-05'), day('2026-12-30'))).toEqual({ daysTogether: 724, daysUntilAnniversary: 6, anniversaryYears: 2 });
  });

  it('is today on the day itself', () => {
    expect(anniversaryInfo(day('2024-12-30'), day('2026-12-30'))).toMatchObject({ daysUntilAnniversary: 0, anniversaryYears: 2 });
  });

  it('handles 29 February in a year without one', () => {
    expect(anniversaryInfo(day('2024-02-29'), day('2026-02-28'))).toMatchObject({ daysUntilAnniversary: 1, anniversaryYears: 2 });
  });
});
