// SCRUM-434/438: the seat table of Pexeso with friends. A player's seat (join order; seat 1 is
// the creator) fixes his colour, shape and spoken name, the same on every device. This module
// is the ONLY place with that table: CSS uses `--seat-1..4` (src/styles/duo.css), components
// use SEAT_SHAPES and seatName().

import { SEATS, type Seat } from '../../shared/roomsProtocol';

/** Seats 1-4 (the rooms protocol's `Seat` since v5). */
export type SeatNumber = Seat;
export const SEAT_NUMBERS: readonly SeatNumber[] = SEATS;

export type SeatColour = 'red' | 'blue' | 'yellow' | 'green';
export type SeatShape = 'circle' | 'triangle' | 'square' | 'star';

export type SeatInfo = Readonly<{
  colour: SeatColour;
  /** The CSS custom property with the colour (`var(--seat-N)`). */
  token: string;
  /** The colour itself (the CSS property's value; tests and contrast checks read it here). */
  hex: string;
  /**
   * Peter (SCRUM-434 review): MY OWN frame is filled with my seat colour and says "You" in white
   * bold: this fill (`--seat-N-own`) keeps white text >= 4.5:1. The seat colour itself, except
   * seat 3, whose golden yellow gives white only 3.9:1: a darker gold for the own fill only.
   */
  own: string;
  shape: SeatShape;
}>;

/**
 * Seat colours (measured contrast, see the SCRUM-438 report): every one >= 3:1 against the page
 * (#fff8eb) and the paper (#fffdf8). Yellow is a deep golden yellow for that reason.
 */
export const SEATS_TABLE: Readonly<Record<SeatNumber, SeatInfo>> = {
  1: { colour: 'red', token: 'var(--seat-1)', hex: '#c8352c', own: '#c8352c', shape: 'circle' },
  2: { colour: 'blue', token: 'var(--seat-2)', hex: '#1f6fc0', own: '#1f6fc0', shape: 'triangle' },
  3: { colour: 'yellow', token: 'var(--seat-3)', hex: '#a77a00', own: '#946c00', shape: 'square' },
  4: { colour: 'green', token: 'var(--seat-4)', hex: '#2a7d3c', own: '#2a7d3c', shape: 'star' },
};

/** The copy a seat's names come from (`copy[lang].duo.seatNames`). */
export type SeatNames = Readonly<Record<SeatColour, Readonly<{ name: string; Name: string }>>>;

/**
 * A seat's spoken name: "red player" (inside a sentence) or "Red player" (`start`: at the start
 * of a sentence or alone).
 */
export function seatName(names: SeatNames, seat: SeatNumber, start = false): string {
  const n = names[SEATS_TABLE[seat].colour];
  return start ? n.Name : n.name;
}
