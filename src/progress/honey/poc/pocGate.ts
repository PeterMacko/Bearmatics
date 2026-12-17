// SCRUM-464 POC gate (thrown away with the POC before merge): the honey POC page shows only on
// a branch preview (`<branch>-bearmatics.pro22.workers.dev`) or a local server; live never.

/** A host that may show the POC (a branch preview or this machine). */
export const isPocHost = (hostname: string) =>
  /^[a-z0-9-]+-bearmatics\.pro22\.workers\.dev$/.test(hostname) ||
  hostname === 'localhost' ||
  hostname === '127.0.0.1';

/** Show the honey POC page instead of the app for this address? */
export const showHoneyPoc = (pathname: string, hostname: string) =>
  /^\/poc\/honey\/?$/.test(pathname) && isPocHost(hostname);
