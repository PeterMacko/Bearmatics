import { cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { useLessonKeys, type LessonKeyHandlers } from './useLessonKeys';

// SCRUM-335 W3b (W3c follow-up 2): which page keys the Logic lesson takes, as one table.

afterEach(cleanup);

/** Page with one of each target the hook looks at. */
function Page() {
  return (
    <div>
      <button className="t-button">b</button>
      <a className="t-link" href="#x">
        a
      </a>
      <input className="t-input" />
      <textarea className="t-textarea" />
      <div role="dialog">
        <span className="t-dialog">d</span>
      </div>
      <span className="t-plain">p</span>
    </div>
  );
}

const handlers = () => ({ onArrow: vi.fn(), onBackspace: vi.fn(), onEnter: vi.fn() });

/** Dispatches a keydown on the target and returns which handler ran and whether the default was prevented. */
function press(
  h: ReturnType<typeof handlers>,
  target: string,
  init: KeyboardEventInit,
  before?: (e: KeyboardEvent) => void,
) {
  const el = target === 'document' ? document.body : document.querySelector(`.t-${target}`)!;
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  if (before) before(event);
  el.dispatchEvent(event);
  const ran = [
    ...h.onArrow.mock.calls.map((c) => `arrow ${c[0]}`),
    ...(h.onBackspace.mock.calls.length ? ['backspace'] : []),
    ...(h.onEnter.mock.calls.length ? ['enter'] : []),
  ];
  return { ran: ran.join(',') || 'none', prevented: event.defaultPrevented };
}

test.each([
  // label, active, target, key init, expected handler, default prevented
  ['arrow on the page', true, 'plain', { key: 'ArrowUp' }, 'arrow up', true],
  ['arrow down', true, 'plain', { key: 'ArrowDown' }, 'arrow down', true],
  ['arrow left on a button', true, 'button', { key: 'ArrowLeft' }, 'arrow left', true],
  ['arrow right in an input', true, 'input', { key: 'ArrowRight' }, 'arrow right', true],
  ['inactive', false, 'plain', { key: 'ArrowUp' }, 'none', false],
  ['inactive Enter', false, 'plain', { key: 'Enter' }, 'none', false],
  ['Ctrl', true, 'plain', { key: 'ArrowUp', ctrlKey: true }, 'none', false],
  ['Alt', true, 'plain', { key: 'ArrowUp', altKey: true }, 'none', false],
  ['Meta', true, 'plain', { key: 'Enter', metaKey: true }, 'none', false],
  ['composing', true, 'plain', { key: 'ArrowUp', isComposing: true }, 'none', false],
  ['Backspace on the page', true, 'plain', { key: 'Backspace' }, 'backspace', true],
  ['Backspace on a button', true, 'button', { key: 'Backspace' }, 'backspace', true],
  ['Backspace in an input', true, 'input', { key: 'Backspace' }, 'none', false],
  ['Backspace in a textarea', true, 'textarea', { key: 'Backspace' }, 'none', false],
  ['Enter on the page', true, 'plain', { key: 'Enter' }, 'enter', true],
  ['Enter on the body', true, 'document', { key: 'Enter' }, 'enter', true],
  ['Enter on a button', true, 'button', { key: 'Enter' }, 'none', false],
  ['Enter on a link', true, 'link', { key: 'Enter' }, 'none', false],
  ['Enter in an input', true, 'input', { key: 'Enter' }, 'none', false],
  ['Enter inside a dialog', true, 'dialog', { key: 'Enter' }, 'none', false],
  ['Enter held down', true, 'plain', { key: 'Enter', repeat: true }, 'none', false],
  ['another key', true, 'plain', { key: 'a' }, 'none', false],
] as const)('%s', (_label, active, target, init, ran, prevented) => {
  render(<Page />);
  const h = handlers();
  renderHook(() => useLessonKeys(active, h));
  expect(press(h, target, init)).toEqual({ ran, prevented });
});

test('a key whose default was already prevented is left alone', () => {
  render(<Page />);
  const h = handlers();
  renderHook(() => useLessonKeys(true, h));
  expect(press(h, 'plain', { key: 'ArrowUp' }, (e) => e.preventDefault())).toEqual({
    ran: 'none',
    prevented: true,
  });
});

test('the handlers of the latest render are used; inactive again removes the listener', () => {
  render(<Page />);
  const first = handlers();
  const second = handlers();
  const { rerender, unmount } = renderHook(
    ({ active, h }: { active: boolean; h: LessonKeyHandlers }) => useLessonKeys(active, h),
    { initialProps: { active: true, h: first as LessonKeyHandlers } },
  );
  rerender({ active: true, h: second });
  press(second, 'plain', { key: 'Enter' });
  expect(first.onEnter).not.toHaveBeenCalled();
  expect(second.onEnter).toHaveBeenCalledTimes(1);
  rerender({ active: false, h: second });
  press(second, 'plain', { key: 'Enter' });
  expect(second.onEnter).toHaveBeenCalledTimes(1);
  rerender({ active: true, h: second });
  unmount();
  press(second, 'plain', { key: 'Enter' });
  expect(second.onEnter).toHaveBeenCalledTimes(1);
});
