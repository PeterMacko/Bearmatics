import './poc.css';
import StillsSection from './StillsSection';
import SummaryMock from './SummaryMock';
import ReplaySection from './ReplaySection';
import WindowSection from './WindowSection';

/**
 * SCRUM-464 POC page `/poc/honey` (preview and localhost only, see pocGate.ts): every honey
 * picture and animation for Peter's look review. Deleted with this folder before the merge.
 */
export default function HoneyPoc() {
  return (
    <main className="poc-page">
      <h1>Honey streak – look preview (POC)</h1>
      <p className="poc-note">
        SCRUM-464. Preview only; thrown away before merge. EN copy unless noted.
      </p>
      <StillsSection />
      <WindowSection />
      <ReplaySection />
      <SummaryMock />
    </main>
  );
}
