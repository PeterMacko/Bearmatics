// SCRUM-456/457: the waiting room's settings block for every room game (replaces SCRUM-448's
// RaceLevelChoice and keeps its behaviour). The creator (seat 1) gets one group per field of the
// game's settings definition (radios with a legend, or the Pexeso card-set tiles); every change
// sends the whole settings ({...current, [field]: value}). Everyone else sees one read-only line
// (not disabled radios) and hears the change politely (never on the first look, a reconnect
// snapshot or a language change). The block always shows the server's settings (`settings`), never
// the tapped value: a change the server ignored snaps back. Only the definitions in
// roomSettingsUi.tsx differ per game; this code never asks which game it is.
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import type { Copy } from '../../i18n';
import CardSetChoice from '../../logic/CardSetChoice';
import type { PexesoSet } from '../../logic/pexeso';
import { ignoreRepeatClick, tooSoonAfter, useAppearedAt } from '../../tapGuard';
import { settingsUi, type AnySettings, type FieldUi, type SettingValue } from './roomSettingsUi';
import type { RoomGame, RoomSettings } from './types';

/**
 * SCRUM-449 (rv-app #7): a new choice this soon after the last one sent is ignored here (the
 * server ignores it too, its 0.5 s gap), so focus stays on the value that will be checked.
 */
export const SETTINGS_GAP_MS = 500;

/** SCRUM-457 rv-app #4: no new settings this long after a change: focus back to the server's. */
export const SNAP_BACK_MS = 1000;

/** The fields' values as one comparable key (the definition's field order). */
const keyOf = (fields: readonly FieldUi<AnySettings>[], s: AnySettings) =>
  fields.map((f) => String(s[f.key])).join('|');

/**
 * SCRUM-457 rv-app #2: the read-only line in parts that never break inside ("10 pictures",
 * "Pokémon cards"): a narrow window wraps it only at the " · " between them.
 */
const SEP = ' · ';
const lineParts = (line: string) =>
  line.split(SEP).flatMap((part, i) => [
    ...(i > 0 ? [SEP] : []),
    <span key={i} className="room-settings-part">
      {part}
    </span>,
  ]);

export default function RoomSettingsBlock({
  t,
  game,
  settings,
  creator,
  onSettings,
  shownAt,
}: {
  t: Copy;
  game: RoomGame;
  /** The room's current settings (the server's). */
  settings: RoomSettings;
  /** Seat 1: the choices; everyone else: the read-only line. */
  creator: boolean;
  onSettings: (settings: RoomSettings) => void;
  /** Changes with every screen change (the repeat-tap guard's settle time restarts). */
  shownAt?: number;
}) {
  const ui = settingsUi(game);
  const s = settings as unknown as AnySettings;
  const now = keyOf(ui.fields, s);
  // The others hear the creator's change (never the first look, never a language change).
  const seen = useRef(now);
  const [news, setNews] = useState({ n: 0, text: '' });
  // SCRUM-449 (rv-app #3): the waiting room appears under the finger (Next game, Play again,
  // Start/Join, a public row's Join): the rest of that tap must not change a setting. Keyboard
  // (detail 0) passes.
  const appearedAt = useAppearedAt({ resetKey: shownAt });
  const ignoredClick = useRef<Event | null>(null);
  // SCRUM-449 (rv-app #7): the last change sent (and when), until the server's settings follow.
  const pending = useRef<{ settings: AnySettings; at: number } | null>(null);
  const blockRef = useRef<HTMLDivElement>(null);
  // SCRUM-457 rv-app #4: a change sent but not answered (the server ignored it: at Start, the
  // 0.5 s gap, a duplicate) leaves focus on an unchecked option; ~1 s later it goes back to the
  // server's value (`current`). Cleared by the server's next settings and on unmount.
  const snapBack = useRef<number | undefined>(undefined);
  const current = useRef(s);
  useEffect(() => {
    current.current = s;
  });
  /** Focus the checked option of `field` when focus is in that field's group. */
  const focusValue = (field: FieldUi<AnySettings>, value: SettingValue) => {
    const block = blockRef.current;
    const active = document.activeElement;
    if (!block || !(active instanceof HTMLInputElement) || active.name !== field.name) return;
    if (!block.contains(active)) return;
    block
      .querySelector<HTMLInputElement>(`input[name="${field.name}"][value="${String(value)}"]`)
      ?.focus();
  };
  useEffect(() => {
    if (seen.current === now) return;
    seen.current = now;
    // rv-app #4: the server answered (any new settings): no snap-back needed.
    window.clearTimeout(snapBack.current);
    if (!creator) setNews((o) => ({ n: o.n + 1, text: ui.chosen(t, s) }));
    // rv-app #7: the server's settings came: focus goes with the checked option.
    else for (const f of ui.fields) focusValue(f, s[f.key]);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- per settings change
  }, [now]);
  useEffect(() => () => window.clearTimeout(snapBack.current), []);
  const data = Object.fromEntries(ui.fields.map((f) => [`data-${f.key}`, s[f.key]]));
  if (!creator)
    return (
      <div
        className={`room-settings ${ui.className} room-settings-read ${ui.readClassName}`}
        {...data}
      >
        {ui.lineArt?.(s)}
        <p className={`room-settings-line ${ui.lineClassName}`}>{lineParts(ui.line(t, s))}</p>
        <p
          className={`sr-only room-settings-news ${ui.newsClassName}`}
          role="status"
          aria-live="polite"
        >
          <span key={news.n}>{news.text}</span>
        </p>
      </div>
    );
  const choose = (field: FieldUi<AnySettings>, value: SettingValue) => {
    const at = performance.now();
    const last = pending.current;
    if (last && at - last.at < SETTINGS_GAP_MS) {
      // Too soon after the last change: ignored; focus back on the value that will be checked.
      focusValue(field, last.settings[field.key]);
      return;
    }
    const next = { ...s, [field.key]: value };
    pending.current = { settings: next, at };
    onSettings(next as unknown as RoomSettings);
    window.clearTimeout(snapBack.current);
    snapBack.current = window.setTimeout(
      () => focusValue(field, current.current[field.key]),
      SNAP_BACK_MS,
    );
  };
  // Before the option's change (it comes from this click; Chromium sends the second click of a
  // double click to the radio itself).
  const capture = (e: MouseEvent) => {
    const tooSoon = e.detail > 0 && tooSoonAfter(appearedAt.current);
    ignoredClick.current = ignoreRepeatClick(e, tooSoon) ? e.nativeEvent : null;
  };
  const ignored = (e: Event) => e === ignoredClick.current;
  return (
    <div ref={blockRef} className={`room-settings ${ui.className} room-settings-edit`} {...data}>
      {ui.fields.map((f) =>
        f.control === 'cardSet' ? (
          <CardSetChoice
            key={f.key}
            t={t}
            name={f.name}
            value={s[f.key] as PexesoSet}
            className={`room-setting ${f.className}`}
            guard={{ capture, ignored }}
            onChange={(v) => choose(f, v)}
          />
        ) : (
          <fieldset key={f.key} className={`session-options room-setting ${f.className}`}>
            <legend>{f.legend(t)}</legend>
            {ui.options[f.key].map((v) => (
              <label key={v} className={f.optionClassName} onClickCapture={capture}>
                <input
                  type="radio"
                  name={f.name}
                  value={String(v)}
                  checked={s[f.key] === v}
                  aria-label={f.optionName(t, v)}
                  onChange={(e) => {
                    if (!ignored(e.nativeEvent)) choose(f, v);
                  }}
                />
                <span aria-hidden="true">{f.optionContent?.(t, v)}</span>
              </label>
            ))}
          </fieldset>
        ),
      )}
    </div>
  );
}
