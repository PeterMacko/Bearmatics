import { describe, expect, test } from 'vitest';
import { aboutCopy } from '../about/aboutCopy';
import { copy } from '../i18n';

// SCRUM-368 owner review (Peter): Slovak texts of the 2-player game, the About page and the
// account/What we store screens speak to the child without a gendered form ("Hrám len ja",
// not "Hrať sám"; no "prihlásený"/"odhlásený"/"dokončil"/"obaja").
const GENDERED =
  /(?<!\p{L})(sám|sama|našiel|našla|prihlásený|prihlásená|prihláseného|odhlásený|odhlásená|dokončil|dokončila|mohol|mohla|obaja)(?!\p{L})/iu;

function texts(value: unknown, path: string, out: [string, string][]) {
  if (typeof value === 'string') out.push([path, value]);
  else if (value && typeof value === 'object')
    for (const [k, v] of Object.entries(value)) texts(v, `${path}.${k}`, out);
  return out;
}

describe('Slovak child-facing texts are gender-neutral (SCRUM-368 review)', () => {
  test('duo, account and About copy: no gendered "sám" style words', () => {
    const all = [
      ...texts(copy.sk.duo, 'duo', []),
      ...texts(copy.sk.account, 'account', []),
      ...texts(aboutCopy.sk, 'about', []),
      ...texts(copy.sk.character, 'character', []),
      ...texts(copy.sk.characterPrice, 'characterPrice', []),
    ];
    const hits = all.filter(([, text]) => GENDERED.test(text));
    expect(hits).toEqual([]);
  });
  test('the code-guessing limiter says it counts by a hashed connection address (About + What we store)', () => {
    const en =
      'To stop code guessing, wrong codes and new games are counted for one minute (games still waiting for a friend until they start, at most 10 minutes), in memory only, by a shortened scrambled form of the connection address (never stored).';
    const sk =
      'Proti hádaniu kódov sa nesprávne kódy a nové hry počítajú jednu minútu (hry čakajúce na kamaráta, kým nezačnú, najviac 10 minút) iba v pamäti, podľa skráteného zakódovaného tvaru adresy pripojenia (nikde sa neukladá).';
    expect(aboutCopy.en.friend.join(' ')).toContain(en);
    expect(aboutCopy.sk.friend.join(' ')).toContain(sk);
    expect(copy.en.account.privacy.join(' ')).toContain(en);
    expect(copy.sk.account.privacy.join(' ')).toContain(sk);
  });
  test('SCRUM-434: the waiting room, full and cancelled texts are size-neutral', () => {
    expect(copy.sk.duo.codeIntro).toBe(
      'Povedz kamarátom tento kód. Ťuknú na Pripojiť sa k súkromnej hre a napíšu ho.',
    );
    expect(copy.en.duo.codeIntro).toBe(
      'Tell your friends this code. They tap Join private game and type it.',
    );
    expect(copy.sk.duo.fullText).toBe('Všetky miesta sú obsadené alebo hra už začala.');
    expect(copy.en.duo.fullText).toBe('All places are taken or the game has started.');
    expect(copy.sk.duo.cancelledTitle).toBe('Hra bola zrušená');
    expect(copy.en.duo.cancelledTitle).toBe('The game was cancelled');
    expect(copy.sk.duo.gamesTitle).toBe('Hry s kamarátmi');
    expect(copy.en.duo.gamesTitle).toBe('Games with friends');
    // No "for two" wording left in the duo copy (SCRUM-434 AC 13).
    const all = [...texts(copy.en.duo, 'duo', []), ...texts(copy.sk.duo, 'duo', [])];
    expect(
      all.filter(([, s]) => /for two|two devices|pre dvoch|dvaja|dvoch zariaden|druhý sa/i.test(s)),
    ).toEqual([]);
  });
  test('the reviewed wording', () => {
    expect(copy.sk.duo.playAlone).toBe('Hrám len ja');
    expect(copy.sk.duo.offlineText).toBe('Môžeš hrať bez kamaráta alebo to skús neskôr.');
    expect(copy.en.duo.playAlone).toBe('Play alone');
    expect(copy.en.duo.offlineText).toBe('You can play alone, or try again later.');
    // A refused Start (SCRUM-371 re-review #3): not about codes.
    expect(copy.sk.duo.busyText).toBe('Práve sa začína veľa hier. Počkaj minútku a skús to znova.');
    expect(copy.en.duo.busyText).toBe(
      'Lots of games are starting right now. Wait a minute, then try again.',
    );
  });
});
