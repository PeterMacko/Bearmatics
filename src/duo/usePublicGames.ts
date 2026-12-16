// SCRUM-430: the hub's live public games list. The only place that opens the lobby connection:
// one client per hub visit (the hub's public games area mounts it, its unmount closes it), so no
// other screen keeps a lobby socket. React's StrictMode mounts twice in development: the first
// client is closed before the second opens (one socket left).
import { useEffect, useState } from 'react';
import { createLobbyClient } from '../rooms/lobbyClient';
import { roomsUrl } from '../rooms/roomsUrl';
import type { LobbyView } from './lobbyView';

const CONNECTING: LobbyView = { status: 'connecting', games: [] };

export function usePublicGames(): LobbyView {
  const [view, setView] = useState<LobbyView>(CONNECTING);
  useEffect(() => {
    const client = createLobbyClient({ baseUrl: roomsUrl(window.location) });
    const off = client.subscribe(setView);
    return () => {
      off();
      client.close();
    };
  }, []);
  return view;
}
