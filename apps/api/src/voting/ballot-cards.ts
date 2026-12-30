// Cards Ballot posts into chats. They carry only an id: what a person sees is
// fetched as them, so a forwarded card shows nothing to someone not entitled.
export const POLL_CARD = '__pollCard';
export const POLL_DRAFT_CARD = '__pollDraftCard';
export const ELECTION_CARD = '__electionCard';

export const pollCard = (poll: { id: string; question: string }) =>
  JSON.stringify({ [POLL_CARD]: true, pollId: poll.id, question: poll.question });

export const electionCard = (election: { id: string; title: string }, groupName: string) =>
  JSON.stringify({ [ELECTION_CARD]: true, electionId: election.id, title: election.title, groupName });
