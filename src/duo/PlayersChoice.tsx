import type { Copy } from '../i18n';

export type Players = 'alone' | 'friend';

/**
 * SCRUM-372: Pexeso levels (Logic 6-8) choose Alone / With a friend where other levels choose
 * the exercise count (same fieldset look and room, so the menu does not reflow and Start does
 * not move). Alone is today's game, unchanged.
 */
export default function PlayersChoice({
  t,
  players,
  onChange,
}: {
  t: Copy;
  players: Players;
  onChange: (players: Players) => void;
}) {
  const options = [
    ['alone', t.duo.alone],
    ['friend', t.duo.withFriend],
  ] as const;
  return (
    <fieldset className="session-options players-options">
      <legend>{t.duo.players}</legend>
      {options.map(([value, label]) => (
        <label key={value}>
          <input
            type="radio"
            name="players"
            value={value}
            checked={players === value}
            onChange={() => onChange(value)}
          />
          <span>{label}</span>
        </label>
      ))}
    </fieldset>
  );
}
