import { PrismaService } from '../prisma.service';

/**
 * What each approved action is connected to. The n8n workflow
 * (automation/n8n/guranda-connections.json) decides which connected steps run;
 * this file supplies their contents, always derived from the database and the
 * input the user approved — never from anything n8n sends.
 */
export interface CalendarEntry {
  title: string;
  start: Date;
  end: Date;
  location?: string;
  remindMinutesBefore: number;
}

export interface Offer {
  /** Button label on the confirmation card. */
  label: string;
  /** What tapping the button says to the assistant. */
  prompt: string;
}

export interface BookingDetails {
  /** Plain-language name of the thing being booked, for the approval prompt. */
  summary: string;
  calendar?: CalendarEntry;
  offer?: Offer;
}

export interface Connection {
  /** Picks the branch in the n8n workflow. */
  kind: 'flight' | 'stay' | 'car' | 'doctor' | 'tickets' | 'other';
  details?: (prisma: PrismaService, input: any) => Promise<BookingDetails | null>;
}

const HOUR = 60 * 60 * 1000;

export function formatWhen(date: Date): string {
  return date.toLocaleString('en-ZA', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: process.env.APP_TIMEZONE || 'Africa/Johannesburg',
  });
}

const rideTo = (place: string, when: Date): Offer => ({
  label: 'Book a ride there',
  prompt: `I need a ride to ${place} for ${formatWhen(when)}`,
});

const count = (n: unknown, one: string) => {
  const total = Number(n) || 1;
  return `${total} ${one}${total === 1 ? '' : 's'}`;
};

const tickets = (
  what: string,
  title: string,
  place: string,
  start: Date,
  minutes: number,
  total: number,
  n: unknown,
): BookingDetails => ({
  summary: `${what} "${title}" at ${place}, ${formatWhen(start)}, ${count(n, 'ticket')}, R${total}`,
  calendar: {
    title,
    start,
    end: new Date(start.getTime() + minutes * 60 * 1000),
    location: place,
    remindMinutesBefore: 120,
  },
  offer: rideTo(place, start),
});

export const CONNECTIONS: Record<string, Connection> = {
  'travel.bookFlight': {
    kind: 'flight',
    details: async (prisma, input) => {
      const f = await prisma.travelFlight.findUnique({ where: { id: input.flightId } });
      if (!f) return null;
      const passengers = Number(input.passengers) || 1;
      const route = `${f.origin} → ${f.destination}`;
      return {
        summary: `flight ${f.flightNumber} ${route}, ${formatWhen(f.departureTime)}, ${count(passengers, 'passenger')}, R${f.price * passengers}`,
        calendar: {
          title: `Flight ${f.flightNumber} ${route}`,
          start: f.departureTime,
          end: f.arrivalTime,
          location: `${f.origin} airport`,
          remindMinutesBefore: 180,
        },
        offer: {
          label: 'Ride to the airport',
          prompt: `I need a ride to the airport in ${f.origin} for my flight on ${formatWhen(f.departureTime)}`,
        },
      };
    },
  },
  'travel.bookStay': {
    kind: 'stay',
    details: async (prisma, input) => {
      const stay = await prisma.travelStay.findUnique({ where: { id: input.stayId } });
      const checkIn = new Date(input.checkIn);
      if (!stay || isNaN(checkIn.getTime())) return null;
      return {
        summary: `stay "${stay.title}" in ${stay.location}, ${input.checkIn} to ${input.checkOut}`,
        calendar: {
          title: `Check in: ${stay.title}`,
          start: checkIn,
          end: new Date(checkIn.getTime() + HOUR),
          location: stay.location,
          remindMinutesBefore: 24 * 60,
        },
        offer: rideTo(`${stay.title}, ${stay.location}`, checkIn),
      };
    },
  },
  'travel.bookCar': {
    kind: 'car',
    details: async (prisma, input) => {
      const car = await prisma.travelCar.findUnique({ where: { id: input.carId } });
      const pickup = new Date(input.pickupDate);
      if (!car || isNaN(pickup.getTime())) return null;
      return {
        summary: `rental car ${car.make} ${car.model} in ${car.location}, ${input.pickupDate} to ${input.returnDate}`,
        calendar: {
          title: `Pick up rental car: ${car.make} ${car.model}`,
          start: pickup,
          end: new Date(pickup.getTime() + HOUR),
          location: car.location,
          remindMinutesBefore: 120,
        },
      };
    },
  },
  'health.bookAppointment': {
    kind: 'doctor',
    details: async (prisma, input) => {
      const doctor = await prisma.healthPractitioner.findUnique({ where: { id: input.practitionerId } });
      const at = new Date(input.scheduledAt);
      if (!doctor || isNaN(at.getTime())) return null;
      return {
        summary: `appointment with ${doctor.name} (${doctor.specialty}), ${formatWhen(at)}, R${doctor.consultationFee}`,
        calendar: {
          title: `Appointment: ${doctor.name}`,
          start: at,
          end: new Date(at.getTime() + HOUR),
          remindMinutesBefore: 60,
        },
        offer: rideTo(`my appointment with ${doctor.name}`, at),
      };
    },
  },
  'entertainment.bookMovie': {
    kind: 'tickets',
    details: async (prisma, input) => {
      const show = await prisma.movieShowtime.findUnique({ where: { id: input.showtimeId }, include: { movie: true } });
      if (!show) return null;
      return tickets('movie', show.movie.title, show.cinema, show.startsAt, show.movie.durationMins || 120, show.price * (Number(input.seats) || 1), input.seats);
    },
  },
  'entertainment.bookConcert': {
    kind: 'tickets',
    details: async (prisma, input) => {
      const c = await prisma.concert.findUnique({ where: { id: input.concertId } });
      if (!c) return null;
      return tickets('concert', `${c.artist}: ${c.title}`, `${c.venue}, ${c.city}`, c.startsAt, 180, c.price * (Number(input.tickets) || 1), input.tickets);
    },
  },
  'entertainment.bookEvent': {
    kind: 'tickets',
    details: async (prisma, input) => {
      const e = await prisma.eventListing.findUnique({ where: { id: input.eventId } });
      if (!e) return null;
      return tickets('event', e.title, `${e.venue}, ${e.city}`, e.startsAt, 180, e.price * (Number(input.tickets) || 1), input.tickets);
    },
  },
  // Connected through n8n, with no follow-up steps yet.
  'ride.request': { kind: 'other' },
  'shopping.placeOrder': { kind: 'other' },
  'eat.placeOrder': { kind: 'other' },
  'health.orderMedicine': { kind: 'other' },
};
