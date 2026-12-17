import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { aboutRoute } from './about/aboutRoute';
import { showHoneyPoc } from './progress/honey/poc/pocGate';
import { parse } from './routing/route';
import './styles/index.css';
const root = createRoot(document.getElementById('root')!);
// SCRUM-218: /about[/sk|/en] is the About page, loaded on demand so the app does not grow.
const about = aboutRoute(location.pathname, navigator.languages ?? [navigator.language]);
// SCRUM-464 (POC, deleted before merge): /poc/honey on a preview or localhost only.
if (showHoneyPoc(location.pathname, location.hostname))
  void import('./progress/honey/poc/HoneyPoc').then(({ default: HoneyPoc }) =>
    root.render(
      <StrictMode>
        <HoneyPoc />
      </StrictMode>,
    ),
  );
else if (about)
  void import('./about/AboutPage').then(({ default: AboutPage }) =>
    root.render(
      <StrictMode>
        <AboutPage language={about.language} />
      </StrictMode>,
    ),
  );
else
  root.render(
    <StrictMode>
      <App startRoute={parse(location.pathname, location.search)} />
    </StrictMode>,
  );
