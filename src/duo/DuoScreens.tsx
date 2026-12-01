import { useEffect, type MouseEvent, type RefObject } from 'react';
import { ROOM_SIZES, type RoomSize } from '../../shared/roomsProtocol';
import { fill, type Copy } from '../i18n';
import Icon from '../Icon';
import MenuHeading from '../MenuHeading';
import { ignoreSettlingTap, useAppearedAt } from '../tapGuard';
import { CodeArt } from './CodeArt';
import { PexesoBack, PexesoFace } from '../logic/PexesoArt';
import { digitName } from './codePictures';
import type { DuoMessage, DuoScreen } from './useDuoState';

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
  code: string | null;
  signedIn: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  /** The game list's Pexeso: the hub. */
  onPexeso: () => void;
  onSize: (size: RoomSize) => void;
  onCreate: () => void;
  onJoin: () => void;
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
          </ul>
        </div>
      </section>
    );
  if (screen.kind === 'hub')
    return (
      <section className="selection pick-screen duo-screen duo-hub">
        <MenuHeading
          eyebrow={d.eyebrow}
          title={d.hubTitle}
          intro={d.hubIntro}
          headingRef={headingRef}
        />
        <div className="pick-panel">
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
          <div className="duo-actions">
            <button
              type="button"
              className="primary duo-start"
              onClick={(event) => {
                if (!guard(event, shownAt.current)) props.onCreate();
              }}
            >
              <Icon name="play" />
              {d.startGame}
            </button>
            <button
              type="button"
              className="secondary duo-join"
              onClick={(event) => {
                if (!guard(event, shownAt.current)) props.onJoin();
              }}
            >
              {d.joinGame}
            </button>
          </div>
          {props.signedIn && <p className="pick-note duo-points-note">{d.pointsNote}</p>}
        </div>
      </section>
    );
  if (screen.kind === 'code' || screen.kind === 'rejoin')
    return (
      <section className="selection pick-screen duo-screen duo-code">
        <MenuHeading
          eyebrow={d.eyebrow}
          title={screen.kind === 'rejoin' ? d.reconnecting : d.codeTitle}
          intro={screen.kind === 'rejoin' ? undefined : d.codeIntro}
          headingRef={headingRef}
        />
        <div className="pick-panel">
          {screen.kind === 'code' && props.code && (
            <CodeTiles
              t={t}
              code={props.code}
              label={fill(d.codeLabel, { code: spokenCode(t, props.code) })}
            />
          )}
          <p className="duo-wait-line" role="status" aria-live="polite">
            {screen.kind === 'rejoin' ? '' : props.code ? d.waitingFriend : d.codeWaiting}
          </p>
        </div>
      </section>
    );
  if (screen.kind === 'join') return <JoinScreen {...props} screen={screen} shownAt={key} />;
  if (screen.kind === 'message')
    return <MessageScreen {...props} message={screen.message} guardAt={shownAt} />;
  return null;
}

/** Join: the typed tiles and the big keypad (number + picture on every key; hardware digits too). */
function JoinScreen({
  t,
  screen,
  headingRef,
  onDigit,
  onErase,
}: Props & { screen: Extract<DuoScreen, { kind: 'join' }> }) {
  const d = t.duo;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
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
  }, [onDigit, onErase]);
  const typed = screen.digits;
  // Calculator order like the app's number pad: 7 8 9 / 4 5 6 / 1 2 3 / 0 and Erase.
  const keys = [7, 8, 9, 4, 5, 6, 1, 2, 3, 0];
  const busy = screen.joining || undefined;
  return (
    <section className="selection pick-screen duo-screen duo-join-screen">
      <MenuHeading
        eyebrow={d.eyebrow}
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
              onClick={() => onDigit(n)}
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
            onClick={onErase}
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
    title: 'noGameTitle' | 'fullTitle' | 'slowTitle' | 'leftTitle' | 'offlineTitle';
    text: 'noGameText' | 'fullText' | 'slowText' | 'leftText' | 'offlineText';
  }
> = {
  'no-game': { title: 'noGameTitle', text: 'noGameText' },
  full: { title: 'fullTitle', text: 'fullText' },
  'slow-down': { title: 'slowTitle', text: 'slowText' },
  left: { title: 'leftTitle', text: 'leftText' },
  offline: { title: 'offlineTitle', text: 'offlineText' },
};

/** Wrong/expired code, full, slow down, friend left, can't connect: the bear says it gently. */
function MessageScreen({
  t,
  message,
  headingRef,
  guardAt,
  onRetry,
  onPlayAlone,
  onMenu,
}: Props & { message: DuoMessage; guardAt: { current: number | null } }) {
  const d = t.duo;
  const m = MESSAGES[message];
  const ending = message === 'left' || message === 'offline';
  return (
    <section className={`selection pick-screen duo-screen duo-message duo-message-${message}`}>
      <MenuHeading
        eyebrow={d.eyebrow}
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
