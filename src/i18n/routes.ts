// SCRUM-377: page titles (the browser tab and history) of the screens that have an address. The
// screen names come from the app's own copy (course names, screen headings); src/routing/route.ts.
export const routesCopy = {
  en: {
    routeTitles: {
      home: 'Bearmatics',
      page: '{screen} – Bearmatics',
      courseLevel: '{course}, level {level}',
      /** Never the nickname: the profile heading says "Hi, {name}!". */
      profile: 'Your profile',
    },
  },
  sk: {
    routeTitles: {
      home: 'Bearmatics',
      page: '{screen} – Bearmatics',
      courseLevel: '{course}, úroveň {level}',
      profile: 'Tvoj profil',
    },
  },
} as const;
