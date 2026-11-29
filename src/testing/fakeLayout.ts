import { expect, vi } from 'vitest';

/**
 * A made-up page layout for the fit hooks (jsdom has none): the test says how wide and tall
 * elements are and where their bottoms are, usually as a function of the size the hook has just
 * set. Spies are restored by Vitest's `restoreMocks`; call `stop()` in `afterEach` for the
 * stubbed globals.
 */
export type FakeLayout = {
  /** `documentElement.clientWidth` / `clientHeight` (the layout viewport). */
  viewport: { width: number; height: number };
  /** `documentElement.scrollHeight`; default: the viewport height (nothing to scroll). */
  scrollHeight?: () => number;
  /** `clientWidth` of other elements, by element; 0 when undefined. */
  clientWidth?: (el: Element) => number | undefined;
  /** `getBoundingClientRect()` of an element; all 0 when undefined. */
  rect?: (el: Element) => Partial<DOMRect> | undefined;
  /** `scrollWidth` of an element; default its clientWidth. */
  scrollWidth?: (el: Element) => number | undefined;
};

/** Every `style.setProperty` call (name and value), in order. */
export type StyleCalls = { name: string; value: string }[];

export function fakeLayout(layout: FakeLayout) {
  const root = () => document.documentElement;
  const width = (el: Element) =>
    el === root() ? layout.viewport.width : (layout.clientWidth?.(el) ?? 0);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
    return width(this);
  });
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
    return this === root() ? layout.viewport.height : 0;
  });
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
    return this === root() ? (layout.scrollHeight?.() ?? layout.viewport.height) : 0;
  });
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(function (this: Element) {
    return layout.scrollWidth?.(this) ?? width(this);
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const r = layout.rect?.(this) ?? {};
    const box = { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, ...r };
    return { ...box, toJSON: () => box } as DOMRect;
  });
  const calls: StyleCalls = [];
  const setProperty = CSSStyleDeclaration.prototype.setProperty;
  vi.spyOn(CSSStyleDeclaration.prototype, 'setProperty').mockImplementation(function (
    this: CSSStyleDeclaration,
    name: string,
    value: string | null,
    priority?: string,
  ) {
    calls.push({ name, value: String(value) });
    setProperty.call(this, name, value, priority);
  });
  // Animation frames run only when the test says so (watchResize waits for the last frame).
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 1;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(nextFrame, callback);
    return nextFrame++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  const observers = new Set<() => void>();
  // What each live ResizeObserver was given to observe.
  const targets = new Map<() => void, Element[]>();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      callback: () => void;
      constructor(callback: () => void) {
        this.callback = callback;
        observers.add(callback);
        targets.set(callback, []);
      }
      observe(target: Element) {
        targets.get(this.callback)?.push(target);
      }
      disconnect() {
        observers.delete(this.callback);
        targets.delete(this.callback);
      }
    },
  );
  // jsdom has no document.fonts: a stand-in the hooks can listen to (see fontsLoaded).
  const fonts = new EventTarget();
  const hadFonts = Object.prototype.hasOwnProperty.call(document, 'fonts');
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
  const runFrames = () => {
    const waiting = [...frames.values()];
    frames.clear();
    waiting.forEach((callback) => callback(0));
  };
  return {
    calls,
    /** The values set for one custom property, in order. */
    values: (name: string) => calls.filter((c) => c.name === name).map((c) => c.value),
    /** Forgets the calls so far (e.g. after the first fit). */
    clear: () => calls.splice(0),
    /** Fires a window resize and runs the animation frame it waits for. */
    resize: () => {
      window.dispatchEvent(new Event('resize'));
      runFrames();
    },
    /** Two window resizes before the animation frame runs. */
    resizeTwice: () => {
      window.dispatchEvent(new Event('resize'));
      window.dispatchEvent(new Event('resize'));
      runFrames();
    },
    /** Calls the live ResizeObservers (like their own first call after `observe`). */
    observe: () => {
      observers.forEach((callback) => callback());
      runFrames();
    },
    /** The elements the live ResizeObservers watch. */
    observed: () => [...targets.values()].flat(),
    /** Fires `loadingdone` on document.fonts (web fonts finished) and runs the frame it waits for. */
    fontsLoaded: () => {
      fonts.dispatchEvent(new Event('loadingdone'));
      runFrames();
    },
    stop: () => {
      vi.unstubAllGlobals();
      if (!hadFonts) delete (document as { fonts?: unknown }).fonts;
    },
  };
}

/** The number of pixels in a custom property ('64px' -> 64), NaN when unset. */
export const px = (el: HTMLElement, name: string) => parseFloat(el.style.getPropertyValue(name));

/**
 * The style calls of one refit by each trigger, after the first fit: a window resize, web fonts
 * finishing (`fontsLoaded`) and a ResizeObserver call. All empty after the hook unmounted.
 */
export function refits(layout: ReturnType<typeof fakeLayout>) {
  const run = (trigger: () => void) => {
    layout.clear();
    trigger();
    return [...layout.calls];
  };
  return {
    resize: run(layout.resize),
    fonts: run(layout.fontsLoaded),
    observer: run(layout.observe),
  };
}

/**
 * The pinned watch of a fit hook: it observes `watched` only; a window resize, web fonts
 * finishing (unless `fonts: false`: then no font listener) and a ResizeObserver call give the
 * same refit; after `unmount` nothing is observed and nothing refits.
 */
export function expectWatchedThenSilent(
  layout: ReturnType<typeof fakeLayout>,
  watched: Element | null,
  unmount: () => void,
  { fonts = true } = {},
) {
  expect(layout.observed()).toEqual([watched]);
  const after = refits(layout);
  expect(after.resize.length).toBeGreaterThan(0);
  if (fonts) expect(after.fonts).toEqual(after.resize);
  else expect(after.fonts).toEqual([]);
  expect(after.observer).toEqual(after.resize);
  unmount();
  expect(layout.observed()).toEqual([]);
  expect(refits(layout)).toEqual({ resize: [], fonts: [], observer: [] });
}
