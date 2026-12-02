import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from '../App';
import { parse } from './route';

// SCRUM-218: the About page's Bearmatics link opens /?lang=sk|en in that language (the address
// itself: src/routing/route.test.tsx).
describe('App start language', () => {
  it('starts in English without a start language, as before', () => {
    render(<App />);
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');
  });

  it('starts in Slovak when opened with ?lang=sk', () => {
    render(<App startRoute={parse('/', '?lang=sk')} />);
    expect(screen.getByRole('button', { name: 'Nastavenia' })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('sk');
  });
});
