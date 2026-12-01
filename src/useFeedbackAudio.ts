import { useCallback, useEffect, useRef, useState } from 'react';
import { FeedbackAudio } from './audio';
import type { Feedback } from './session';

/** A sound of the feedback audio (`FeedbackAudio.play`). */
type Cue = Parameters<FeedbackAudio['play']>[0];

/**
 * Feedback sounds for a practice session. Sound is wanted by default but only activated by
 * `activateSound`, which must be called synchronously from a click/tap/submit handler (never
 * from an effect) so browsers accept it as a user gesture. Each reaction plays once per
 * attempt, and the completion fanfare once per session, even when muted or blocked.
 */
export function useFeedbackAudio(
  feedback: Feedback | undefined,
  attempts: number | undefined,
  done: boolean | undefined,
) {
  const [audio] = useState(() => new FeedbackAudio());
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [soundReady, setSoundReady] = useState(false);
  const desiredSound = useRef(true);
  const readySound = useRef(false);
  const activation = useRef(0);
  const pendingSound = useRef(false);
  const [soundBusy, setSoundBusy] = useState(false);
  const [audioUnavailable, setAudioUnavailable] = useState(false);
  const lastReaction = useRef('');
  const completionConsumed = useRef(false);
  useEffect(
    () => () => {
      ++activation.current;
      pendingSound.current = false;
      readySound.current = false;
      audio.dispose();
    },
    [audio],
  );
  /** Sound on and allowed: plays `cue`. */
  const playIfOn = (cue: Cue) => {
    if (desiredSound.current && readySound.current) audio.play(cue);
  };
  /**
   * Like playIfOn; a play that fails marks sound as unavailable (until it is allowed again).
   * The same function while `audio` stays, so the effects below run when they did before.
   */
  const playOrMarkFailed = useCallback(
    (cue: Cue) => {
      if (desiredSound.current && readySound.current && !audio.play(cue)) {
        readySound.current = false;
        setSoundReady(false);
        setAudioUnavailable(true);
      }
    },
    [audio],
  );
  useEffect(() => {
    if (feedback !== 'correct' && feedback !== 'incorrect') {
      lastReaction.current = '';
      return;
    }
    const key = `${feedback}:${attempts}`;
    if (lastReaction.current === key) return;
    lastReaction.current = key;
    playOrMarkFailed(feedback);
  }, [feedback, attempts, soundEnabled, playOrMarkFailed]);
  useEffect(() => {
    if (!done || completionConsumed.current) return;
    // Consume even when muted/blocked/pending: activation must not replay history.
    completionConsumed.current = true;
    playOrMarkFailed('complete');
  }, [done, playOrMarkFailed]);
  // Only invoke synchronously from interaction handlers, never from effects.
  const activateSound = async () => {
    if (!desiredSound.current || readySound.current || pendingSound.current) return;
    const revision = ++activation.current;
    pendingSound.current = true;
    setSoundBusy(true);
    const enabled = await audio.setEnabled(true);
    if (revision !== activation.current) return;
    pendingSound.current = false;
    readySound.current = enabled;
    setSoundReady(enabled);
    setAudioUnavailable(!enabled);
    setSoundBusy(false);
  };
  const toggleSound = () => {
    const target = !desiredSound.current;
    desiredSound.current = target;
    setSoundEnabled(target);
    if (target) void activateSound();
    else {
      ++activation.current;
      pendingSound.current = false;
      readySound.current = false;
      void audio.setEnabled(false);
      setSoundReady(false);
      setSoundBusy(false);
      setAudioUnavailable(false);
    }
  };
  /**
   * A game's own cue, only when sound is on and already allowed (follows Mute): a new bear badge
   * (SCRUM-117), a moved picture's pop, the bear's soft step on the logic grid (SCRUM-262), a
   * Pexeso card turning over (SCRUM-324), a pair found in the 2-player game ('correct', the
   * same chime single-player Pexeso plays through its feedback; SCRUM-368 review).
   */
  const play = (cue: 'badge' | 'pop' | 'step' | 'flip' | 'correct') => playIfOn(cue);
  /**
   * SCRUM-172: the bear's growl when it is tapped. Follows Mute; the tap is a user gesture, so
   * it may also allow sound that no Start has allowed yet (menus).
   */
  const playGrowl = () => {
    if (!desiredSound.current) return;
    if (readySound.current) {
      audio.play('growl');
      return;
    }
    void activateSound().then(() => playIfOn('growl'));
  };
  /** Call when a new session starts so its reactions and fanfare can play. */
  const resetForNewSession = () => {
    completionConsumed.current = false;
    lastReaction.current = '';
  };
  return {
    soundEnabled,
    soundReady,
    soundBusy,
    audioUnavailable,
    activateSound,
    toggleSound,
    resetForNewSession,
    play,
    playGrowl,
  };
}
