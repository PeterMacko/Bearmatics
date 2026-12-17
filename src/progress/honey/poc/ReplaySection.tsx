import { useRef, useState, type MouseEvent } from 'react';
import HoneyPour from '../HoneyPour';
import HoneyWarmUp from '../HoneyWarmUp';
import { TIER_DAYS } from '../tier';
import { pocCopy, type PocLanguage } from './pocCopy';
import { Picker } from './WindowSection';

/** The warm-up cases: 1 jar, 3 jars, hive (cost chosen to show the SK plural forms). */
export const WARM_CASES = [
  { id: 'one', label: '1 jar', days: 10, cost: 1 },
  { id: 'three', label: '3 jars', days: 45, cost: 4 },
  { id: 'hive', label: 'hive', days: 150, cost: 20 },
] as const;

export type Playing =
  | { kind: 'pour'; to: number; reduced: boolean }
  | { kind: 'warm'; days: number; cost: number; reduced: boolean };

/** One full screen playing (or none); closes back to its Replay button. */
export function FullScreenPlayer({
  playing,
  language,
  onDone,
}: {
  playing: Playing | null;
  language: PocLanguage;
  onDone: () => void;
}) {
  if (!playing) return null;
  const t = pocCopy[language];
  if (playing.kind === 'pour')
    return (
      <HoneyPour
        from={playing.to - 1}
        to={playing.to}
        line={t.milestone(playing.to)}
        reduced={playing.reduced}
        onDone={onDone}
      />
    );
  return (
    <HoneyWarmUp
      days={playing.days}
      line={t.warmed(playing.cost)}
      reduced={playing.reduced}
      onDone={onDone}
    />
  );
}

/** Sections (c) and (d): Replay buttons for every full screen, normal and reduced motion. */
export default function ReplaySection() {
  const [playing, setPlaying] = useState<Playing | null>(null);
  const [language, setLanguage] = useState<PocLanguage>('en');
  const opener = useRef<HTMLButtonElement | null>(null);
  const play = (next: Playing) => (event: MouseEvent<HTMLButtonElement>) => {
    opener.current = event.currentTarget;
    setPlaying(next);
  };
  const close = () => {
    setPlaying(null);
    opener.current?.focus({ preventScroll: true });
  };
  const buttons = (reduced: boolean) => (
    <>
      <div className="poc-actions">
        {TIER_DAYS.map((to) => (
          <button
            key={to}
            type="button"
            className="poc-button"
            data-testid={`replay-pour-${to}${reduced ? '-reduced' : ''}`}
            onClick={play({ kind: 'pour', to, reduced })}
          >
            Milestone {to - 1}→{to}
          </button>
        ))}
      </div>
      <div className="poc-actions">
        {WARM_CASES.map((c) => (
          <button
            key={c.id}
            type="button"
            className="poc-button"
            data-testid={`replay-warm-${c.id}${reduced ? '-reduced' : ''}`}
            onClick={play({ kind: 'warm', days: c.days, cost: c.cost, reduced })}
          >
            Warm-up {c.label} ({c.days} days, −{c.cost})
          </button>
        ))}
      </div>
    </>
  );
  return (
    <section className="poc-section" aria-labelledby="poc-replays">
      <h2 id="poc-replays">(c) Full screens – Replay</h2>
      <p className="poc-note">
        Milestone pours (6, 14, 30, 40, 60, 80, 120) and warm-ups. They close by themselves; a tap
        (or Escape) skips.
      </p>
      <Picker
        name="replay-language"
        label="Language"
        options={[
          { value: 'en' as const, label: 'EN' },
          { value: 'sk' as const, label: 'SK' },
        ]}
        value={language}
        onChange={setLanguage}
      />
      {buttons(false)}
      <h2 id="poc-reduced">(d) The same with reduced motion</h2>
      <p className="poc-note">Final picture only, no movement; closes after a short time.</p>
      {buttons(true)}
      <FullScreenPlayer playing={playing} language={language} onDone={close} />
    </section>
  );
}
