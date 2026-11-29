// The app's windows over every screen, in their DOM order (SCRUM-335 RF-01 part 2): the
// leaderboard, the streak offer, settings, the maths hint, the Pexeso help and the leave
// question. App decides which is open and what each does; null means closed.
import type { ComponentProps, JSXElementConstructor } from 'react';
import HintDialog from './HintDialog';
import HintPanel from './HintPanel';
import type { Copy, Language } from './i18n';
import LeaveDialog from './LeaveDialog';
import PexesoHelpDialog from './logic/PexesoHelpDialog';
import type { useMathsLesson } from './math/useMathsLesson';
import LeaderboardDialog from './progress/LeaderboardDialog';
import StreakOffer from './progress/StreakOffer';
import { MAX_HINT_STAGE } from './session';
import SettingsDialog from './SettingsDialog';

/** A window's props without the copy (and `K`): what App hands over while it is open. */
type Without<C extends JSXElementConstructor<any>, K extends string = never> = Omit<
  ComponentProps<C>,
  K | 't'
>;

export default function AppDialogs({
  t,
  language,
  leaderboard,
  offer,
  settings,
  hint,
  pexesoHelp,
  leave,
}: {
  t: Copy;
  language: Language;
  leaderboard: Without<typeof LeaderboardDialog> | null;
  offer: Without<typeof StreakOffer> | null;
  settings: Without<typeof SettingsDialog, 'language'> | null;
  hint: (NonNullable<ReturnType<typeof useMathsLesson>['hint']> & { onClose: () => void }) | null;
  pexesoHelp: Without<typeof PexesoHelpDialog> | null;
  leave: Without<typeof LeaveDialog> | null;
}) {
  return (
    <>
      {leaderboard && <LeaderboardDialog t={t.points} {...leaderboard} />}
      {offer && <StreakOffer t={t.points} {...offer} />}
      {settings && <SettingsDialog t={t} language={language} {...settings} />}
      {hint && (
        <HintDialog
          title={t.hint}
          closeLabel={t.closeHint}
          nextLabel={hint.session.hintStage >= MAX_HINT_STAGE ? t.allHints : t.nextHint}
          nextDisabled={hint.session.hintStage >= MAX_HINT_STAGE}
          onClose={hint.onClose}
          onNext={hint.showHint}
          triggerRef={hint.hintRef}
        >
          {hint.session.reviewing && <p className="review-note">{t.reviewHelp}</p>}
          <HintPanel exercise={hint.current} stage={hint.session.hintStage} language={language} />
        </HintDialog>
      )}
      {pexesoHelp && <PexesoHelpDialog t={t} {...pexesoHelp} />}
      {leave && <LeaveDialog t={t} {...leave} />}
    </>
  );
}
