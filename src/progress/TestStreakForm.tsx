import { useEffect, useState, type FormEvent } from 'react';
import { setTestStreak, testStreakAvailable, type Progress, type Streak } from './api';

/**
 * SCRUM-466 (AC13): the preview-only "Test streak" form in the streak window, for Peter and QA:
 * streak, missed days, played today and points, then Apply sets them on the server and the app
 * shows the answer. Shown only when the server has the setter (GET /api/test/streak 200 on
 * previews; live answers 404, so nothing shows). Plain English: a test tool, not for children.
 */
export default function TestStreakForm({
  streak,
  points,
  onApplied,
}: {
  streak: Streak;
  points: number | null;
  onApplied: (progress: Progress) => void;
}) {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let live = true;
    void testStreakAvailable().then((on) => live && setAvailable(on));
    return () => {
      live = false;
    };
  }, []);
  const [days, setDays] = useState(String(streak.streak));
  const [missed, setMissed] = useState('0');
  const [today, setToday] = useState(streak.today);
  const [total, setTotal] = useState(points === null ? '' : String(points));
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');
  if (!available) return null;
  const apply = async (event: FormEvent) => {
    event.preventDefault();
    // Never `disabled` while it saves (focus would drop to body): aria-disabled + early return.
    if (state === 'busy') return;
    setState('busy');
    try {
      const progress = await setTestStreak({
        streak: Number(days),
        missed: Number(missed),
        playedToday: today,
        ...(total.trim() !== '' && { points: Number(total) }),
      });
      onApplied(progress);
      setState('done');
    } catch {
      setState('failed');
    }
  };
  return (
    <form className="test-streak" aria-label="Test streak" onSubmit={(event) => void apply(event)}>
      <p className="test-streak-title">Test streak (preview only)</p>
      <label>
        Streak
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={999}
          value={days}
          onChange={(event) => setDays(event.target.value)}
        />
      </label>
      <label>
        Missed days
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={30}
          value={missed}
          onChange={(event) => setMissed(event.target.value)}
        />
      </label>
      <label className="test-streak-check">
        <input
          type="checkbox"
          checked={today}
          onChange={(event) => setToday(event.target.checked)}
        />
        Played today
      </label>
      <label>
        Points
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={100000}
          value={total}
          onChange={(event) => setTotal(event.target.value)}
        />
      </label>
      <button type="submit" aria-disabled={state === 'busy' || undefined}>
        Apply
      </button>
      <p className="test-streak-state" role="status">
        {state === 'done' ? 'Applied.' : state === 'failed' ? 'Could not apply.' : ''}
      </p>
    </form>
  );
}
