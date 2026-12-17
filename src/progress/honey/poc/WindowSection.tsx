import { useRef, useState } from 'react';
import HintDialog from '../../../HintDialog';
import type { HoneyLook } from '../art';
import HoneyDrops from '../HoneyDrops';
import HoneyScene from '../HoneyScene';
import { pocCopy, windowLines, type PocLanguage, type PocState } from './pocCopy';
import { POC_DAYS } from './StillsSection';

const STATES: { state: PocState; label: string }[] = [
  { state: 'today', label: 'normal (lesson done today)' },
  { state: 'waiting', label: 'not yet today' },
  { state: 'frozen', label: 'frozen' },
];
const LOOK: Record<PocState, HoneyLook> = { today: 'normal', waiting: 'faded', frozen: 'frozen' };

/** Small radio-like button row. */
export function Picker<T extends string | number>({
  label,
  options,
  value,
  onChange,
  name,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  name: string;
}) {
  return (
    <div className="poc-picker" role="group" aria-label={label}>
      <span className="poc-picker-label">{label}</span>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="poc-pick"
          data-picker={name}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** The window's content: animated scene + text (same as in the real window later). */
function WindowBody({
  days,
  state,
  language,
  reduced,
}: {
  days: number;
  state: PocState;
  language: PocLanguage;
  reduced?: boolean;
}) {
  return (
    <div className="poc-window-body">
      <HoneyScene days={days} look={LOOK[state]} size={150} reduced={reduced} />
      {windowLines(days, state, language).map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}

/** Section (b): the streak window mock with a tier picker, plus (c) the drops replay. */
export default function WindowSection() {
  const [days, setDays] = useState<number>(31);
  const [state, setState] = useState<PocState>('today');
  const [language, setLanguage] = useState<PocLanguage>('en');
  const [reduced, setReduced] = useState(false);
  const [open, setOpen] = useState(false);
  const [drops, setDrops] = useState<{ key: number; reduced: boolean } | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const t = pocCopy[language];
  const dayOptions = [...POC_DAYS, 31, 85]
    .sort((a, b) => a - b)
    .map((d) => ({ value: d, label: String(d) }));
  return (
    <section className="poc-section" aria-labelledby="poc-window">
      <h2 id="poc-window">(b) Streak window</h2>
      <p className="poc-note">
        Tap on the streak in the top bar opens this window (like the badge details). The picture
        moves while the window is open; reduced motion shows it still.
      </p>
      <Picker name="days" label="Days" options={dayOptions} value={days} onChange={setDays} />
      <Picker
        name="state"
        label="State"
        options={STATES.map((s) => ({ value: s.state, label: s.label }))}
        value={state}
        onChange={setState}
      />
      <Picker
        name="language"
        label="Language"
        options={[
          { value: 'en' as const, label: 'EN' },
          { value: 'sk' as const, label: 'SK' },
        ]}
        value={language}
        onChange={setLanguage}
      />
      <Picker
        name="reduced"
        label="Motion"
        options={[
          { value: 'full', label: 'normal' },
          { value: 'reduced', label: 'reduced' },
        ]}
        value={reduced ? 'reduced' : 'full'}
        onChange={(v) => setReduced(v === 'reduced')}
      />
      <div className="poc-actions">
        <button
          ref={opener}
          type="button"
          className="poc-button"
          data-testid="open-window"
          aria-label={t.label(days)}
          onClick={() => setOpen(true)}
        >
          Open the streak window
        </button>
      </div>
      <div className="poc-window-texts">
        <h3>Texts for {days} days (both languages)</h3>
        {(['en', 'sk'] as const).map((lang) => (
          <p key={lang}>
            <b>{lang.toUpperCase()}</b>: {windowLines(days, state, lang).join(' ')}
          </p>
        ))}
      </div>
      <h3>Every tier in the window (animated, then reduced)</h3>
      <div className="poc-scene-grid">
        {POC_DAYS.map((d) =>
          (d === 0 ? (['today'] as const) : (['today', 'frozen'] as const)).map((s) => (
            <figure key={`${d}-${s}`} className="poc-scene-card" data-days={d} data-state={s}>
              <HoneyScene days={d} look={LOOK[s]} size={110} reduced={reduced} />
              <figcaption>
                {d} days{s === 'frozen' ? ', frozen' : ''}
              </figcaption>
            </figure>
          )),
        )}
      </div>
      <h3>(c) Drops into the jar (summary, a new streak day)</h3>
      <div className="poc-actions">
        <button
          type="button"
          className="poc-button"
          data-testid="replay-drops"
          onClick={() => setDrops((d) => ({ key: (d?.key ?? 0) + 1, reduced: false }))}
        >
          Replay drops ({days} days)
        </button>
        <button
          type="button"
          className="poc-button"
          data-testid="replay-drops-reduced"
          onClick={() => setDrops((d) => ({ key: (d?.key ?? 0) + 1, reduced: true }))}
        >
          Replay drops – reduced motion
        </button>
      </div>
      <div className="poc-drops-stage" data-testid="drops-stage">
        <span className="poc-summary">
          <span className="poc-check" aria-hidden="true">
            ✓
          </span>
          <HoneyDrops
            key={drops?.key ?? 0}
            days={Math.max(1, days)}
            size={44}
            reduced={drops?.reduced ?? true}
          />
          <span>{Math.max(1, days)}</span>
        </span>
        <span className="poc-drops-big">
          <HoneyDrops
            key={`big-${drops?.key ?? 0}`}
            days={Math.max(1, days)}
            size={150}
            reduced={drops?.reduced ?? true}
          />
          <span className="poc-note">same, enlarged</span>
        </span>
      </div>
      {open && (
        <HintDialog
          title={t.title}
          closeLabel={t.close}
          titleId="poc-streak-title"
          closeOnShade
          onClose={() => setOpen(false)}
          triggerRef={opener}
        >
          <WindowBody days={days} state={state} language={language} reduced={reduced} />
        </HintDialog>
      )}
    </section>
  );
}
