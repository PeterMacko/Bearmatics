import type { ReactNode } from 'react';

/**
 * Original button icons (SCRUM-172), drawn in the button's text colour. Decorative only: the
 * button's text stays its accessible name, so every icon is hidden from assistive technology.
 */
type IconName =
  | 'replay'
  | 'list'
  | 'play'
  | 'door'
  | 'unlock'
  | 'lock'
  | 'lockOpen'
  | 'cross'
  | 'tick'
  | 'back'
  | 'wand'
  | 'pencil'
  | 'key'
  | 'bin';

const SHAPES: Record<IconName, ReactNode> = {
  // Circular arrow: Play again and every Try again.
  replay: (
    <>
      <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
      <path d="M19.5 3.5v4.8h-4.8" />
    </>
  ),
  // List: three lines with dots (Choose level).
  list: (
    <>
      <circle cx="5" cy="6.5" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="5" cy="17.5" r="1.4" fill="currentColor" stroke="none" />
      <path d="M9.5 6.5H20M9.5 12H20M9.5 17.5H20" />
    </>
  ),
  // Play triangle: Keep practising.
  play: <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" strokeLinejoin="round" />,
  // Door with an arrow out: Choose a new trail.
  door: (
    <>
      <path d="M13 4H5.5v16H13" />
      <path d="M10 12h10.5M17 8.5l3.5 3.5-3.5 3.5" />
    </>
  ),
  // Open padlock: Unlock.
  unlock: (
    <>
      <rect x="4.5" y="11" width="15" height="9.5" rx="2" />
      <path d="M8 11V7.5a4 4 0 0 1 7.6-1.7" />
    </>
  ),
  // Closed padlock (SCRUM-430): the private game buttons. The open padlock with its shackle down.
  lock: (
    <>
      <rect x="4.5" y="11" width="15" height="9.5" rx="2" />
      <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
    </>
  ),
  // Wide-open padlock (SCRUM-430 review): Public. The shackle swung up and out to the side of a
  // narrower body, so it reads as open at 19 px next to the closed `lock` (`unlock`'s small gap
  // did not).
  lockOpen: (
    <>
      <rect x="8.5" y="11" width="12" height="9.5" rx="2" />
      <path d="M12 11V5.8a3.5 3.5 0 0 0-7 0v2.4" />
    </>
  ),
  // Cross: No thanks.
  cross: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  // Tick: Yes.
  tick: <path d="M4.5 12.5l4.8 4.8L19.5 7" />,
  // Left arrow: Back.
  back: <path d="M19.5 12h-15M10.5 6l-6 6 6 6" />,
  // Magic wand with sparkles: Surprise me (SCRUM-273).
  wand: (
    <>
      <path d="M4 20L14.5 9.5" />
      <path d="M13 8l3 3" strokeWidth="3.4" />
      <path d="M18.5 2.5v4M16.5 4.5h4" strokeWidth="1.8" />
      <path d="M20.5 10v3M19 11.5h3" strokeWidth="1.8" />
      <path d="M10 2.5v3M8.5 4h3" strokeWidth="1.8" />
    </>
  ),
  // Pencil: change a profile value, Dress your bear (SCRUM-281).
  pencil: (
    <>
      <path d="M4.5 19.5l1-4.6L15.4 5a2.1 2.1 0 0 1 3 0l.6.6a2.1 2.1 0 0 1 0 3L9.1 18.5z" />
      <path d="M13.5 7l3.5 3.5" />
    </>
  ),
  // Key: Change password.
  key: (
    <>
      <circle cx="7.5" cy="15.5" r="4" />
      <path d="M10.4 12.6L19.5 3.5M15.5 7.5l2.5 2.5M13 10l2 2" />
    </>
  ),
  // Rubbish bin: Delete account.
  bin: (
    <>
      <path d="M4 6.5h16M9.5 6.5V4h5v2.5" />
      <path d="M6.5 6.5l1 13.5h9l1-13.5" />
      <path d="M10.2 10.5v6M13.8 10.5v6" />
    </>
  ),
};

export default function Icon({ name }: { name: IconName }) {
  return (
    <svg
      className="button-icon"
      data-icon={name}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {SHAPES[name]}
    </svg>
  );
}
