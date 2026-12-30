import type { RuntimeTool } from '../ai-runtime/llm-adapter.interface';
import { geocodeAddress } from '../common/geocoding';

// The one thing @ai can put in a chat besides words: a trip filled in from what
// was said there. It books nothing; the person who asked opens it and confirms.
export const RIDE_DRAFT_CARD = '__rideDraftCard';
export const PROPOSE_RIDE = 'propose_ride';

const MODES = { me: 'self', them: 'for', ask_them: 'ask' } as const;

export function proposeRideTool(direct: boolean): RuntimeTool {
  return {
    name: PROPOSE_RIDE,
    description:
      'Put a ready-to-book ride in the chat for the person who asked. Use it when the newest @ai request is to get, book or ask for a ride.',
    inputSchema: {
      type: 'object',
      properties: {
        for: {
          type: 'string',
          enum: direct ? ['me', 'them', 'ask_them'] : ['me'],
          description: direct
            ? "me: a ride for the person asking. them: the person asking books and pays a ride for the other person. ask_them: the person asking wants the other person to book and pay their ride."
            : 'A ride for the person asking.',
        },
        pickupAddress: { type: 'string', description: 'Where to be picked up. Leave out if nobody said.' },
        dropoffAddress: { type: 'string', description: 'Where the trip goes' },
        rideClass: { type: 'string', enum: ['GO', 'COMFORT', 'XL'] },
      },
      required: ['for', 'dropoffAddress'],
    },
  };
}

async function place(address: unknown) {
  if (typeof address !== 'string' || !address.trim()) return null;
  const found = await geocodeAddress(address);
  return found ? { lat: found.lat, lng: found.lng, address: address.trim().slice(0, 200) } : null;
}

/** The message to post: a card, or a sentence saying what is missing. */
export async function rideProposal(
  input: any,
  requesterId: string,
  other: { id: string; name: string } | null,
): Promise<string> {
  const mode = other ? (MODES[input?.for as keyof typeof MODES] ?? 'self') : 'self';
  const dropoff = await place(input?.dropoffAddress);
  if (!dropoff) return "I couldn't find that destination. Try again with a fuller address.";
  const pickup = await place(input?.pickupAddress);
  return JSON.stringify({
    [RIDE_DRAFT_CARD]: true,
    requesterId,
    mode,
    person: mode === 'self' ? null : other,
    pickup,
    dropoff,
    rideClass: ['GO', 'COMFORT', 'XL'].includes(input?.rideClass) ? input.rideClass : 'GO',
  });
}
