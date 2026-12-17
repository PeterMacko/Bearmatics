import { useEffect, useRef, type MouseEvent, type RefObject } from 'react';
import { ROOM_SIZES, type RoomSize, type Seat, type SeatView } from '../../shared/roomsProtocol';
import { fill, type Copy } from '../i18n';
import Icon from '../Icon';
import MenuHeading from '../MenuHeading';
import { ignoreSettlingTap, tooSoonAfter, useAppearedAt } from '../tapGuard';
import { CodeArt } from './CodeArt';
import CardSetChoice from '../logic/CardSetChoice';
import { PexesoBack, PexesoFace } from '../logic/PexesoArt';
import type { PexesoSet } from '../logic/pexeso';
import type { TrailLevel } from '../logic/numberTrail';
import { digitName } from './codePictures';
import { PublicGamesArea } from './PublicGames';
import { useCompactList } from './useCompactList';
import { usePublicGames } from './usePublicGames';
import RaceGameIcon from './RaceGameIcon';
import RaceLevelChoice from './RaceLevelChoice';
import type { DuoMessage, DuoScreen } from './useDuoState';
import WaitingRoom from './WaitingRoom';

/**
 * The repeat click of a double tap and a tap in the first 600 ms after the screen changed are
 * the rest of the tap that changed it (Start → code, Join → keypad, a message's buttons).
 * Keyboard activation (detail 0) always works.
 */
const guard = (event: MouseEvent, shownAt: number | null) =>
  ignoreSettlingTap(event, shownAt, 'pass');

/** Pexeso in the game list: a card back and a card face (a bear), decorative. */
function PexesoGameIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect x="4" y="4" width="56" height="56" rx="14" fill="#c9e3b8" />
      <g transform="rotate(-8 20 32)">
        <rect
          x="7"
          y="15"
          width="26"
          height="34"
          rx="5"
          fill="#fffdf8"
          stroke="#34334f"
          strokeWidth="1.5"
        />
        <svg x="8" y="19" width="24" height="26">
          <PexesoBack />
        </svg>
      </g>
      <g transform="rotate(8 44 32)">
        <rect
          x="31"
          y="15"
          width="26"
          height="34"
          rx="5"
          fill="#fffdf8"
          stroke="#34334f"
          strokeWidth="1.5"
        />
        <svg x="32" y="20" width="24" height="24">
          <PexesoFace picture="bear" />
        </svg>
      </g>
    </svg>
  );
}

/** One code digit: its number and its picture; spoken "3, frog". */
function CodeTile({ t, digit }: { t: Copy; digit: number | null }) {
  return (
    <span className="duo-tile" data-empty={digit === null || undefined} role="listitem">
      {digit === null ? (
        <span className="sr-only">{t.duo.emptySlot}</span>
      ) : (
        <>
          <span className="duo-tile-digit" aria-hidden="true">
            {digit}
          </span>
          <span className="duo-tile-art" aria-hidden="true">
            <CodeArt digit={digit} />
          </span>
          <span className="sr-only">{digitName(t.duo.names, digit)}</span>
        </>
      )}
    </span>
  );
}

function CodeTiles({ t, code, label }: { t: Copy; code: string; label: string }) {
  const digits = Array.from({ length: 4 }, (_, i) => (i < code.length ? Number(code[i]) : null));
  return (
    <div className="duo-tiles" role="list" aria-label={label}>
      {digits.map((digit, i) => (
        <CodeTile key={i} t={t} digit={digit} />
      ))}
    </div>
  );
}

const spokenCode = (t: Copy, code: string) =>
  [...code].map((c) => digitName(t.duo.names, Number(c))).join('; ');

type Props = {
  t: Copy;
  screen: DuoScreen;
  /** Changes with every screen change (focus, tap guards). */
  shownAt: number;
  size: RoomSize;
  /** SCRUM-391: the hub's Cards choice (sent with Start). */
  cardSet: PexesoSet;
  code: string | null;
  /** SCRUM-434: the room's taken seats and this device's seat (null until the room answers). */
  seats: readonly SeatView[] | null;
  you: Seat | null;
  /** SCRUM-434: the creator's Start in the waiting room. */
  onStart: () => void;
  signedIn: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  /** Hardware keys type the code (false while a window, e.g. Settings, is open over it). */
  keysActive: boolean;
  /** The game list's Pexeso: the hub. */
  onPexeso: () => void;
  /** SCRUM-448: the game of the hub, waiting room and messages (Pexeso or Trail race). */
  game: 'pexeso' | 'trail';
  /** SCRUM-448: the game list's Trail race: its create screen. */
  onRace: () => void;
  /** SCRUM-448: the race room's level (the creator chooses it in the waiting room). */
  level: TrailLevel;
  onLevel: (level: TrailLevel) => void;
  onSize: (size: RoomSize) => void;
  onCardSet: (set: PexesoSet) => void;
  /** SCRUM-430: Private (false) or Public (true). */
  onCreate: (isPublic: boolean) => void;
  onJoin: () => void;
  /** SCRUM-430: the code screen's game is in the public list. */
  publicGame: boolean;
  /** SCRUM-430: a tap on a row of the public list joins that game. */
  onJoinListed: (code: string) => void;
  /** SCRUM-430: the full/no-game message came from a listed join: its button goes to the hub. */
  listedJoin: boolean;
  onHub: () => void;
  onDigit: (digit: number) => void;
  onErase: () => void;
  onRetry: () => void;
  onPlayAlone: () => void;
  onMenu: () => void;
};

/** SCRUM-372: the screens before and around a game with a friend (Back is in the app bar). */
export default function DuoScreens(props: Props) {
  const { t, screen, shownAt: key, headingRef } = props;
  const d = t.duo;
  const shownAt = useAppearedAt({ resetKey: key });
  if (screen.kind === 'games')
    return (
      <section className="selection pick-screen duo-screen duo-games">
        <MenuHeading
          eyebrow={d.gamesTitle}
          title={d.gamesChoose}
          intro={d.gamesIntro}
          headingRef={headingRef}
        />
        <div className="pick-panel">
          {/* SCRUM-368: the 2-player games as level-menu cards (one today, room for more). */}
          <ul className="level-options course-options duo-game-list" aria-label={d.gamesTitle}>
            <li>
              <button
                type="button"
                className="level-option course-option duo-game-pexeso"
                aria-labelledby="duo-game-pexeso-title"
                aria-describedby="duo-game-pexeso-detail"
                onClick={(event) => {
                  if (!guard(event, shownAt.current)) props.onPexeso();
                }}
              >
                <span className="course-icon">
                  <PexesoGameIcon />
                </span>
                <span>
                  <span id="duo-game-pexeso-title" className="level-title course-title">
                    {d.pexesoTitle}
                  </span>
                  <span id="duo-game-pexeso-detail" className="level-detail">
                    {d.pexesoDetail}
                  </span>
                </span>
                <span className="course-arrow" aria-hidden="true">
                  →
                </span>
              </button>
            </li>
            <li>
              {/* SCRUM-448: Trail race (the same Number trail for everyone, on time). */}
              <button
                type="button"
                className="level-option course-option duo-game-race"
                aria-labelledby="duo-game-race-title"
                aria-describedby="duo-game-race-detail"
                onClick={(event) => {
                  if (!guard(event, shownAt.current)) props.onRace();
                }}
              >
                <span className="course-icon">
                  <RaceGameIcon />
                </span>
                <span>
                  <span id="duo-game-race-title" className="level-title course-title">
                    {d.race.title}
                  </span>
                  <span id="duo-game-race-detail" className="level-detail">
                    {d.race.detail}
                  </span>
                </span>
                <span className="course-arrow" aria-hidden="true">
                  →
                </span>
              </button>
            </li>
          </ul>
        </div>
      </section>
    );
  const race = props.game === 'trail';
  if (screen.kind === 'hub')
    return (
      <section
        className={`selection pick-screen duo-screen duo-hub${race ? ' duo-race-hub' : ''}`}
        data-game={props.game}
      >
        <MenuHeading
          eyebrow={race ? d.race.eyebrow : d.eyebrow}
          title={d.hubTitle}
          intro={d.hubIntro}
          headingRef={headingRef}
        />
        <div className="pick-panel">
          {/* SCRUM-448: a race has no pictures or cards (its level is chosen in the room). */}
          {!race && (
            <>
              <fieldset className="session-options duo-sizes">
                <legend>{d.pictures}</legend>
                {ROOM_SIZES.map((n) => (
                  <label key={n}>
                    <input
                      type="radio"
                      name="duo-size"
                      checked={props.size === n}
                      onChange={() => props.onSize(n)}
                    />
                    <span>
                      {n} <span>{d.picturesWord}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              {/* SCRUM-391: the creator picks the cards; the friend who joins sees the same set. */}
              <CardSetChoice
                t={t}
                name="duo-cards"
                value={props.cardSet}
                className="duo-card-sets"
                onChange={props.onCardSet}
              />
            </>
          )}
          {/* SCRUM-430: Start a game: Private (the filled default) or Public, one row. */}
          <div className="duo-start-group" role="group" aria-labelledby="duo-start-label">
            <p id="duo-start-label" className="duo-start-label">
              {d.startGame}
            </p>
            <div className="duo-start-row">
              <button
                type="button"
                className="primary duo-start duo-start-private"
                onClick={(event) => {
                  if (!guard(event, shownAt.current)) props.onCreate(false);
                }}
              >
                <Icon name="lock" />
                {d.startPrivate}
              </button>
              <button
                type="button"
                className="secondary duo-start-public"
                onClick={(event) => {
                  if (!guard(event, shownAt.current)) props.onCreate(true);
                }}
              >
                <Icon name="lockOpen" />
                {d.startPublic}
              </button>
            </div>
          </div>
          <HubPublicGames {...props} hubShownAt={shownAt} />
          <div className="duo-actions">
            <button
              type="button"
              className="secondary duo-join"
              onClick={(event) => {
                if (!guard(event, shownAt.current)) props.onJoin();
              }}
            >
              <Icon name="lock" />
              {d.joinGame}
            </button>
          </div>
          {props.signedIn && <p className="pick-note duo-points-note">{d.pointsNote}</p>}
        </div>
      </section>
    );
  if (screen.kind === 'code')
    return (
      <WaitingRoom
        t={t}
        code={props.code}
        tiles={(code) => (
          <CodeTiles t={t} code={code} label={fill(d.codeLabel, { code: spokenCode(t, code) })} />
        )}
        publicGame={props.publicGame}
        seats={props.seats}
        you={props.you}
        shownAt={key}
        headingRef={headingRef}
        onStart={props.onStart}
        eyebrow={race ? d.race.eyebrow : undefined}
        levelBlock={
          race ? (
            <RaceLevelChoice
              t={t}
              level={props.level}
              creator={props.you === 1}
              onLevel={props.onLevel}
              shownAt={key}
            />
          ) : undefined
        }
      />
    );
  if (screen.kind === 'rejoin')
    return (
      <section className="selection pick-screen duo-screen duo-code">
        <MenuHeading
          eyebrow={props.game === 'trail' ? d.race.eyebrow : d.eyebrow}
          title={d.reconnecting}
          headingRef={headingRef}
        />
        <div className="pick-panel">
          <p className="duo-wait-line" role="status" aria-live="polite" />
        </div>
      </section>
    );
  if (screen.kind === 'join') return <JoinScreen {...props} screen={screen} guardAt={shownAt} />;
  if (screen.kind === 'message')
    return <MessageScreen {...props} message={screen.message} guardAt={shownAt} />;
  return null;
}

/**
 * The hub's public games: inline or compact (measured live), one lobby subscription for both
 * (it lives as long as the hub: switching modes keeps it).
 */
function HubPublicGames({
  t,
  onJoinListed,
  hubShownAt,
}: Props & { hubShownAt: { current: number | null } }) {
  const lobby = usePublicGames();
  const areaRef = useRef<HTMLDivElement>(null);
  const compact = useCompactList(areaRef);
  return (
    <PublicGamesArea
      t={t}
      view={lobby}
      compact={compact}
      areaRef={areaRef}
      hubShownAt={hubShownAt}
      onJoin={onJoinListed}
    />
  );
}

/**
 * A key on the keypad: a pointer tap in the first 600 ms after the keypad appeared is the rest of
 * the tap that opened it (Join, Type the code again) and is ignored. After that every tap counts,
 * also quick repeats on the same key (a code like 1111 is a "quadruple click", detail 1-4).
 * Keyboard activation (detail 0) always works.
 */
function keyTooSoon(event: MouseEvent, shownAt: number | null) {
  if (event.detail === 0 || !tooSoonAfter(shownAt)) return false;
  event.preventDefault();
  return true;
}

/** Join: the typed tiles and the big keypad (number + picture on every key; hardware digits too). */
function JoinScreen({
  t,
  game,
  screen,
  headingRef,
  keysActive,
  guardAt,
  onDigit,
  onErase,
}: Props & {
  screen: Extract<DuoScreen, { kind: 'join' }>;
  guardAt: { current: number | null };
}) {
  const d = t.duo;
  useEffect(() => {
    if (!keysActive) return;
    const onKey = (event: KeyboardEvent) => {
      // A held-down key repeats: one digit per press.
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (/^[0-9]$/.test(event.key)) {
        event.preventDefault();
        onDigit(Number(event.key));
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        onErase();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [keysActive, onDigit, onErase]);
  const typed = screen.digits;
  // Calculator order like the app's number pad: 7 8 9 / 4 5 6 / 1 2 3 / 0 and Erase.
  const keys = [7, 8, 9, 4, 5, 6, 1, 2, 3, 0];
  const busy = screen.joining || undefined;
  return (
    <section className="selection pick-screen duo-screen duo-join-screen">
      <MenuHeading
        eyebrow={game === 'trail' ? d.race.eyebrow : d.eyebrow}
        title={d.joinTitle}
        intro={d.joinIntro}
        headingRef={headingRef}
      />
      <div className="pick-panel">
        <CodeTiles
          t={t}
          code={typed}
          label={typed ? fill(d.typed, { code: spokenCode(t, typed) }) : d.typedNone}
        />
        <div className="duo-keypad" role="group" aria-label={d.keypad}>
          {keys.map((n) => (
            <button
              key={n}
              type="button"
              className={`duo-key duo-key-${n}`}
              aria-label={digitName(d.names, n)}
              aria-disabled={busy}
              onClick={(event) => {
                if (!keyTooSoon(event, guardAt.current)) onDigit(n);
              }}
            >
              <span className="duo-key-digit" aria-hidden="true">
                {n}
              </span>
              <span className="duo-key-art" aria-hidden="true">
                <CodeArt digit={n} />
              </span>
            </button>
          ))}
          <button
            type="button"
            className="duo-key duo-key-erase"
            aria-label={d.erase}
            aria-disabled={busy || !typed || undefined}
            onClick={(event) => {
              if (!keyTooSoon(event, guardAt.current)) onErase();
            }}
          >
            <span aria-hidden="true">⌫</span>
          </button>
        </div>
        <p className="duo-wait-line" role="status" aria-live="polite">
          {screen.joining ? d.joining : ''}
        </p>
      </div>
    </section>
  );
}

const MESSAGES: Record<
  DuoMessage,
  {
    title:
      | 'noGameTitle'
      | 'fullTitle'
      | 'slowTitle'
      | 'leftTitle'
      | 'offlineTitle'
      | 'expiredTitle'
      | 'cancelledTitle'
      | 'othersStarted';
    text:
      | 'noGameText'
      | 'fullText'
      | 'slowText'
      | 'busyText'
      | 'leftText'
      | 'offlineText'
      | 'expiredText'
      | 'cancelledText';
  }
> = {
  'no-game': { title: 'noGameTitle', text: 'noGameText' },
  full: { title: 'fullTitle', text: 'fullText' },
  'slow-down': { title: 'slowTitle', text: 'slowText' },
  busy: { title: 'slowTitle', text: 'busyText' },
  left: { title: 'leftTitle', text: 'leftText' },
  offline: { title: 'offlineTitle', text: 'offlineText' },
  expired: { title: 'expiredTitle', text: 'expiredText' },
  cancelled: { title: 'cancelledTitle', text: 'cancelledText' },
  // rv-app 1: my seat was freed and the others started a new game (start or join another).
  restarted: { title: 'othersStarted', text: 'cancelledText' },
};

/**
 * Wrong/expired code, full, slow down, everyone else left, can't connect, the waiting room ran
 * out, the creator cancelled the room,
 * Start refused (many games starting): the bear says it gently.
 */
function MessageScreen({
  t,
  game,
  message,
  headingRef,
  guardAt,
  onCreate,
  publicGame,
  onRetry,
  onPlayAlone,
  onMenu,
  onHub,
  listedJoin,
}: Props & { message: DuoMessage; guardAt: { current: number | null } }) {
  const d = t.duo;
  const m = MESSAGES[message];
  const ending = message === 'left' || message === 'offline';
  return (
    <section className={`selection pick-screen duo-screen duo-message duo-message-${message}`}>
      <MenuHeading
        eyebrow={game === 'trail' ? d.race.eyebrow : d.eyebrow}
        title={d[m.title]}
        intro={d[m.text]}
        headingRef={headingRef}
      />
      <div className="pick-panel">
        <div className="duo-actions">
          {ending ? (
            <>
              <button
                type="button"
                className="primary duo-play-alone"
                onClick={(event) => {
                  if (!guard(event, guardAt.current)) onPlayAlone();
                }}
              >
                <Icon name="play" />
                {d.playAlone}
              </button>
              <button
                type="button"
                className="secondary duo-menu"
                onClick={(event) => {
                  if (!guard(event, guardAt.current)) onMenu();
                }}
              >
                <Icon name="list" />
                {d.backToMenu}
              </button>
            </>
          ) : message === 'cancelled' || message === 'restarted' ? (
            // SCRUM-434: the creator left the waiting room (rv-app 1: or the others started a new
            // game without me): back to the hub (start or join another).
            <button
              type="button"
              className="primary duo-menu"
              onClick={(event) => {
                if (!guard(event, guardAt.current)) onHub();
              }}
            >
              <Icon name="list" />
              {d.backToMenu}
            </button>
          ) : message === 'expired' || message === 'busy' ? (
            <button
              type="button"
              className="primary duo-start"
              onClick={(event) => {
                if (!guard(event, guardAt.current)) onCreate(publicGame);
              }}
            >
              <Icon name="play" />
              {d.startGame}
            </button>
          ) : listedJoin && (message === 'full' || message === 'no-game') ? (
            // SCRUM-430: a game tapped in the public list was taken or ended: another one.
            <button
              type="button"
              className="primary duo-another"
              onClick={(event) => {
                if (!guard(event, guardAt.current)) onHub();
              }}
            >
              <Icon name="list" />
              {d.chooseAnother}
            </button>
          ) : (
            <button
              type="button"
              className="primary duo-retry"
              onClick={(event) => {
                if (!guard(event, guardAt.current)) onRetry();
              }}
            >
              {d.typeAgain}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
