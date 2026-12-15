// SCRUM-430: what the hub shows of the rooms server's public games list. Placeholder types until
// helper 1's `src/rooms/lobbyClient.ts` (protocol v4) is merged; then they come from there.
import type { RoomSize } from '../../shared/roomsProtocol';
import type { PexesoSet } from '../logic/pexeso';

export type LobbyGame = Readonly<{ code: string; size: RoomSize; set: PexesoSet }>;
export type LobbyStatus = 'connecting' | 'open' | 'unavailable';
/** `games`: longest waiting first, at most 12. */
export type LobbyView = Readonly<{ status: LobbyStatus; games: readonly LobbyGame[] }>;
