/**
 * The control whose word sound is playing (for its playing highlight): the speaker, an English
 * listen word button, a Word search word (`index` in the grid's list), the Word search letters
 * button, or a word just found in the grid.
 */
export type PlaySource =
  | { kind: 'speaker' }
  | { kind: 'word'; word: string }
  | { kind: 'ws-word'; index: number }
  | { kind: 'ws-letters' }
  | { kind: 'found' };
