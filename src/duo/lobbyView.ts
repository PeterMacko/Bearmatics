// SCRUM-430: the public games list types the hub uses (from the rooms lobby client, SCRUM-429).
export type { LobbyGame } from '../../shared/roomsProtocol';
export type { LobbyStatus, LobbyView } from '../rooms/lobbyClient';
import type { LobbyGame } from '../../shared/roomsProtocol';

/**
 * A row of the public list: any room game (one list; SCRUM-456: its words and picture come from
 * the game's settings definition, roomSettingsUi.tsx).
 */
export type ListedGame = LobbyGame;
