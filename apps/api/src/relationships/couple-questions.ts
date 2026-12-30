// One question a day for each couple. Both answer on their own; neither sees
// the other's answer until they have given theirs.
export const DAILY_QUESTIONS: string[] = [
  'What made you smile today?',
  'What is one thing I did recently that you appreciated?',
  'If we had a free Saturday and no budget limit, what would we do?',
  'What song makes you think of us?',
  'What is something you want us to try this month?',
  'When did you last feel really close to me?',
  'What is a small habit of mine you secretly like?',
  'What meal would you love us to cook together?',
  'Where do you see us a year from now?',
  'What is something you are worried about that I could help with?',
  'What was your first impression of me?',
  'What is your favourite photo of us, and why?',
  'What makes you feel most loved: words, time, help, gifts or touch?',
  'What is one thing you wish we did more often?',
  'Which of our memories would you relive?',
  'What is something new you learned about me this year?',
  'What would our perfect date night look like?',
  'What is a dream you have not told me much about?',
  'How can I make this week easier for you?',
  'What is the funniest thing that has happened to us?',
  'What do you think we are really good at as a team?',
  'What is one tradition you would like us to start?',
  'What did you want to be when you were little?',
  'What is a place you want to show me?',
  'What is something I say that always gets to you, in a good way?',
  'What is the best advice you have ever had about love?',
  'What would you like to be celebrated for?',
  'What is one thing you would like us to save up for?',
  'How do you like to be cheered up after a bad day?',
  'What is something you are proud of us for?',
  'If we wrote a book about us, what would this chapter be called?',
  'What is a film or series you would like us to watch together?',
  'What is one thing you forgive easily, and one you find hard?',
  'What does a good morning with me look like?',
  'What is something you miss from when we started?',
  'What is a challenge we got through that you think made us stronger?',
  'What would you cook for me if you wanted to impress me?',
  'What is one boundary or need you would like me to understand better?',
  'What are you grateful for about us today?',
  'What is one promise you would like us to make each other?',
];

/** The same question for both people all day, a different one tomorrow. */
export function questionFor(relationshipId: string, day: Date): string {
  let seed = 0;
  for (const ch of relationshipId) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const dayNumber = Math.floor(day.getTime() / 86_400_000);
  return DAILY_QUESTIONS[(seed + dayNumber) % DAILY_QUESTIONS.length];
}

/** Today's date in South Africa (UTC+2, no daylight saving), as a plain date. */
export function localDay(now = new Date()): Date {
  const shifted = new Date(now.getTime() + 2 * 3_600_000);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
}

/** Days together, and how long until the anniversary comes round again. */
export function anniversaryInfo(since: Date, today: Date) {
  const start = Date.UTC(since.getUTCFullYear(), since.getUTCMonth(), since.getUTCDate());
  const daysTogether = Math.max(0, Math.round((today.getTime() - start) / 86_400_000));
  // Date.UTC rolls 29 February over to 1 March in other years, which is fine.
  let next = Date.UTC(today.getUTCFullYear(), since.getUTCMonth(), since.getUTCDate());
  if (next < today.getTime()) next = Date.UTC(today.getUTCFullYear() + 1, since.getUTCMonth(), since.getUTCDate());
  const daysUntil = Math.round((next - today.getTime()) / 86_400_000);
  const years = new Date(next).getUTCFullYear() - since.getUTCFullYear();
  return { daysTogether, daysUntilAnniversary: daysUntil, anniversaryYears: years };
}
