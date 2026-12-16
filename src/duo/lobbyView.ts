// SCRUM-430: the public games list types the hub uses (from the rooms lobby client, SCRUM-429).
export type { LobbyGame } from '../../shared/roomsProtocol';
export type { LobbyStatus, LobbyView } from '../rooms/lobbyClient';
import type { LobbyGame } from '../../shared/roomsProtocol';
import type { TrailLevel } from '../logic/numberTrail';

/** SCRUM-448: a listed Trail race (rooms protocol v6's lobby row of a race). */
export type RaceLobbyGame = Readonly<{
  code: string;
  game: 'trail';
  level: TrailLevel;
  players: 1 | 2 | 3;
}>;
/** A row of the public list: a Pexeso game or a race. */
export type ListedGame = LobbyGame | RaceLobbyGame;
export const isRaceRow = (g: ListedGame): g is RaceLobbyGame =>
  (g as { game?: unknown }).game === 'trail';
