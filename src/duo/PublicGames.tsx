// SCRUM-430: the public games list on the Pexeso with a friend hub. One list component for the
// inline area and the compact button's window: a row per waiting game (its 4 code tiles, the
// picture count and the card back), and one polite status line (the count, loading, empty or
// can't load). Rows are not live-announced; the status line is.
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type RefObject,
} from 'react';
import BearIcon from '../account/BearIcon';
import HintDialog from '../HintDialog';
import Icon from '../Icon';
import { fill, pointsText, type Copy } from '../i18n';
import { PexesoBack } from '../logic/PexesoArt';
import { ignoreRepeatClick, SCREEN_SETTLE_MS, tooSoonAfter, useAppearedAt } from '../tapGuard';
import { CodeArt } from './CodeArt';
import { CODE_PICTURES } from './codePictures';
import { isRaceRow, type ListedGame, type LobbyView } from './lobbyView';
import RaceGameIcon from './RaceGameIcon';

/** "Loading public games…" waits this long (a quick answer shows no flash). */
export const LOBBY_LOADING_DELAY_MS = 400;
/** A row must have been at its place this long before a pointer tap on it counts. */
export const ROW_SETTLE_MS = 300;

/** Slovak's three forms: 1, 2-4, 0 and 5+. */
const form = (n: number) => (n === 1 ? 0 : n >= 2 && n <= 4 ? 1 : 2);

/** "3 frog, 7 owl, 0 cat, 1 dog". */
const spokenDigits = (t: Copy, code: string) =>
  [...code].map((c) => `${c} ${t.duo.names[CODE_PICTURES[Number(c)]]}`).join(', ');

/** SCRUM-434: the players in a listed game (1-3; the lobby client checks it). */
const playersOf = (game: ListedGame): number | null =>
  game.players >= 1 && game.players <= 3 ? game.players : null;

/**
 * A row's spoken name: "Join game 3 frog, 7 owl, 0 cat, 1 dog. 10 pictures, Classic cards, 2 of
 * 4 players".
 */
export function gameName(t: Copy, game: ListedGame): string {
  // SCRUM-448: a race says its game and level instead of pictures and cards.
  const name = isRaceRow(game)
    ? fill(t.duo.race.publicRow, { code: spokenDigits(t, game.code), n: game.level - 8 })
    : fill(t.duo.publicRow, {
        code: spokenDigits(t, game.code),
        size: pointsText(t.duo.sizeUnits, game.size),
        cards: t.duo.listCards[game.set],
      });
  const n = playersOf(game);
  return n === null ? name : `${name}, ${fill(t.duo.publicPlayers[form(n)], { n })}`;
}

/** The polite status line: count, empty, can't load, or (after a moment) loading. */
export function statusText(t: Copy, view: LobbyView, loadingShown: boolean): string {
  const d = t.duo;
  if (view.status === 'unavailable') return d.publicUnavailable;
  if (view.status === 'connecting') return loadingShown ? d.publicLoading : '';
  const n = view.games.length;
  if (n === 0) return d.publicNone;
  return fill(d.publicWaiting[form(n)], { games: pointsText(d.gameUnits, n) });
}

/** The compact button's spoken name: "Public games, 3 waiting" / "..., none waiting". */
export function compactName(t: Copy, count: number): string {
  if (count === 0) return t.duo.publicButtonNone;
  return fill(t.duo.publicButton[form(count)], { n: count });
}

/** Games shown (none unless the list is open). */
export const shownGames = (view: LobbyView) => (view.status === 'open' ? view.games : []);

function useLoadingShown(status: LobbyView['status']) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (status !== 'connecting') return;
    const timer = window.setTimeout(() => setShown(true), LOBBY_LOADING_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      setShown(false);
    };
  }, [status]);
  return shown && status === 'connecting';
}

/**
 * Since when each code has been at its row (rows move up when a game above them leaves; a tap
 * meant for the old row must not join the game that slid under the finger).
 */
function useRowSince(games: readonly ListedGame[]) {
  const since = useRef(new Map<string, { index: number; at: number }>());
  useLayoutEffect(() => {
    const now = performance.now();
    const next = new Map<string, { index: number; at: number }>();
    games.forEach((g, index) => {
      const old = since.current.get(g.code);
      next.set(g.code, old && old.index === index ? old : { index, at: now });
    });
    since.current = next;
  }, [games]);
  return since;
}

function GameRow({
  t,
  game,
  onTap,
}: {
  t: Copy;
  game: ListedGame;
  onTap: (event: MouseEvent, code: string) => void;
}) {
  return (
    <li>
      <button
        type="button"
        className="duo-public-row"
        data-code={game.code}
        data-game={isRaceRow(game) ? 'trail' : 'pexeso'}
        aria-label={gameName(t, game)}
        onClick={(event) => onTap(event, game.code)}
      >
        <span className="duo-public-tiles" aria-hidden="true">
          {[...game.code].map((c, i) => (
            <span key={i} className="duo-public-tile">
              <span className="duo-public-digit">{c}</span>
              <span className="duo-public-art">
                <CodeArt digit={Number(c)} />
              </span>
            </span>
          ))}
        </span>
        <span className="duo-public-size" aria-hidden="true">
          {isRaceRow(game)
            ? fill(t.duo.race.publicLevel, { n: game.level - 8 })
            : pointsText(t.duo.sizeUnits, game.size)}
        </span>
        {playersOf(game) !== null && (
          // SCRUM-434: the players as a small bear and "2/4" (pre-readers see the number).
          <span className="duo-public-players" aria-hidden="true">
            <BearIcon size={18} />
            <span>{playersOf(game)}/4</span>
          </span>
        )}
        {isRaceRow(game) ? (
          // SCRUM-448: a race shows its picture where a Pexeso row shows its card back.
          <span className="duo-public-back duo-public-race" aria-hidden="true">
            <RaceGameIcon />
          </span>
        ) : (
          <span
            className="pexeso-card duo-public-back"
            data-state="down"
            data-set={game.set}
            aria-hidden="true"
          >
            <span className="pexeso-face">
              <PexesoBack set={game.set} />
            </span>
          </span>
        )}
      </button>
    </li>
  );
}

/** The rows and the status line (inline and in the window). */
export function PublicGamesList({
  t,
  view,
  onJoin,
}: {
  t: Copy;
  view: LobbyView;
  onJoin: (code: string) => void;
}) {
  const games = shownGames(view);
  const appearedAt = useAppearedAt();
  const rowSince = useRowSince(games);
  const loadingShown = useLoadingShown(view.status);
  const joined = useRef(false);
  const onTap = (event: MouseEvent, code: string) => {
    if (joined.current) return void event.preventDefault();
    // Keyboard (detail 0) always works; a pointer tap not in the list's first 600 ms, not the
    // second tap of a double tap, and only on a row that has stayed at its place for a moment.
    if (event.detail !== 0) {
      const row = rowSince.current.get(code);
      const tooSoon =
        tooSoonAfter(appearedAt.current) || !row || tooSoonAfter(row.at, { ms: ROW_SETTLE_MS });
      if (ignoreRepeatClick(event, tooSoon)) return;
    }
    joined.current = true;
    onJoin(code);
  };
  return (
    <div className="duo-public-list">
      {games.length > 0 && (
        // QA L2: Firefox makes a scrolling box a Tab stop of its own (an unnamed one before the
        // first row); -1 keeps it out of the Tab order, the rows stay reachable and scroll it.
        <ul className="duo-public-rows" tabIndex={-1}>
          {games.map((game) => (
            <GameRow key={game.code} t={t} game={game} onTap={onTap} />
          ))}
        </ul>
      )}
      <p className="duo-public-status" role="status" aria-live="polite">
        {statusText(t, view, loadingShown)}
      </p>
    </div>
  );
}

/**
 * The hub's public games: inline (heading + list) when at least two rows fit, else (`compact`)
 * one button with the live count that opens the list in a window.
 */
export function PublicGamesArea({
  t,
  view,
  compact,
  areaRef,
  hubShownAt,
  onJoin,
}: {
  t: Copy;
  view: LobbyView;
  compact: boolean;
  /** The area's element (the hub measures what fits). */
  areaRef?: RefObject<HTMLDivElement | null>;
  /** When the hub appeared (its first 600 ms ignore taps on the compact button). */
  hubShownAt: { current: number | null };
  onJoin: (code: string) => void;
}) {
  const d = t.duo;
  const [open, setOpen] = useState(false);
  // The window belongs to compact mode: growing to inline closes it (the list is on the page).
  if (open && !compact) setOpen(false);
  const opener = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  /** rv-app #6: the window was open when the hub was last compact. */
  const openWhileCompact = useRef(false);
  // Closed by growing to inline, its opener left with the compact button and focus would drop
  // to body: the inline list's heading takes it instead (focusable by script only).
  useLayoutEffect(() => {
    if (compact) {
      openWhileCompact.current = open;
      return;
    }
    if (!openWhileCompact.current) return;
    openWhileCompact.current = false;
    heading.current?.focus({ preventScroll: true });
  }, [compact, open]);
  const count = shownGames(view).length;
  if (!compact)
    return (
      <section
        ref={areaRef}
        className="duo-public duo-public-inline"
        aria-labelledby="duo-public-heading"
      >
        <h3 ref={heading} id="duo-public-heading" className="duo-public-heading" tabIndex={-1}>
          {d.publicTitle}
        </h3>
        <PublicGamesList t={t} view={view} onJoin={onJoin} />
      </section>
    );
  return (
    <div ref={areaRef} className="duo-public duo-public-compact">
      <button
        ref={opener}
        type="button"
        className="secondary duo-public-open"
        aria-label={compactName(t, count)}
        aria-haspopup="dialog"
        onClick={(event) => {
          if (open) return;
          if (ignoreRepeatClick(event, event.detail > 0 && tooSoonAfter(hubShownAt.current)))
            return;
          setOpen(true);
        }}
      >
        <Icon name="list" />
        <span>{d.publicTitle}</span>
        <span className="duo-public-badge" aria-hidden="true">
          {count}
        </span>
      </button>
      {open && (
        <HintDialog
          titleId="duo-public-title"
          title={d.publicTitle}
          closeLabel={d.closePublic}
          onClose={() => setOpen(false)}
          triggerRef={opener}
          closeOnShade
          settleMs={SCREEN_SETTLE_MS}
        >
          <PublicGamesList
            t={t}
            view={view}
            onJoin={(code) => {
              setOpen(false);
              onJoin(code);
            }}
          />
        </HintDialog>
      )}
    </div>
  );
}
