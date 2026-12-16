// SCRUM-430: the public games list types the hub uses (from the rooms lobby client, SCRUM-429).
export type { LobbyGame } from '../../shared/roomsProtocol';
export type { LobbyStatus, LobbyView } from '../rooms/lobbyClient';
import type { LobbyGame } from '../../shared/roomsProtocol';

/** SCRUM-448: a listed Trail race (rooms protocol v6's lobby row of a race). */
export type RaceLobbyGame = Extract<LobbyGame, { game: 'trail' }>;
/** A row of the public list: a Pexeso game or a race (one list, both games). */
export type ListedGame = LobbyGame;
export const isRaceRow = (g: ListedGame): g is RaceLobbyGame => g.game === 'trail';
