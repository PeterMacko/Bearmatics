import type { HoneyLook } from '../art';
import HoneyIcon from '../HoneyIcon';

/** The tiers the POC shows (every picture + a 3-digit day). */
export const POC_DAYS = [0, 1, 6, 14, 30, 40, 60, 80, 120, 365] as const;
const LOOKS: { look: HoneyLook; title: string; note: string }[] = [
  { look: 'normal', title: 'Normal', note: 'a lesson already counted today' },
  { look: 'faded', title: 'Faded', note: 'not yet today (top bar and summary only)' },
  { look: 'frozen', title: 'Frozen', note: 'crystallized jars / sleeping hive' },
];

/** Top bar look: picture + day number (0 days: the picture only, like today). */
function Chip({ days, look, size }: { days: number; look: HoneyLook; size: number }) {
  return (
    <span className={`poc-chip ${look}`} data-size={size}>
      <HoneyIcon days={days} look={look} size={size} />
      {days >= 1 && <span className="poc-chip-days">{days}</span>}
    </span>
  );
}

/** Section (a): every tier x look at the real sizes. */
export default function StillsSection() {
  return (
    <section className="poc-section" aria-labelledby="poc-stills">
      <h2 id="poc-stills">(a) Still pictures</h2>
      <p className="poc-note">
        Top bar 20 / 22 / 28 px with the day number; summary 44 px; leaderboard row 20 px. No
        movement in the top bar or the leaderboard.
      </p>
      {LOOKS.map(({ look, title, note }) => (
        <div key={look} className="poc-look" data-look={look}>
          <h3>
            {title} <span className="poc-note">({note})</span>
          </h3>
          <div className="poc-still-grid">
            {POC_DAYS.map((days) => (
              <div key={days} className="poc-still-card" data-days={days}>
                <div className="poc-still-head">{days} days</div>
                <div className="poc-bar-row" aria-label="top bar sizes">
                  <Chip days={days} look={look} size={20} />
                  <Chip days={days} look={look} size={22} />
                  <Chip days={days} look={look} size={28} />
                </div>
                <div className={`poc-summary ${look}`}>
                  <span className="poc-check" aria-hidden="true">
                    ✓
                  </span>
                  <HoneyIcon days={days} look={look} size={44} />
                  {days >= 1 && <span>{days}</span>}
                </div>
                {look !== 'faded' && (
                  <div className="poc-lb-row">
                    <span className="poc-lb-place">3</span>
                    <span className="poc-lb-name">Mia</span>
                    <span className={`poc-lb-streak ${look}`}>
                      <HoneyIcon days={days} look={look} size={20} />
                      {days >= 1 && days}
                    </span>
                    <span className="poc-lb-points">1 240</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
