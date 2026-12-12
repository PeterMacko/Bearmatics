// SCRUM-386 review (app #8): main 3ed28e4's rendered markup of the 15 Classic card faces and
// the paw back, so tests compare the Classic art with main instead of with itself. Generated
// from a checkout of 3ed28e4 (`git worktree add --detach <dir> 3ed28e4`, node_modules
// symlinked): `renderToStaticMarkup(<PexesoFace picture={p} />)` for each of its
// `PEXESO_PICTURES` and `renderToStaticMarkup(<PexesoBack />)` of its `src/logic/PexesoArt.tsx`,
// bundled with `npx esbuild --bundle --platform=node --jsx=automatic --loader:.css=empty`.
// Do not edit by hand: a Classic art change must fail the tests that use this.
export const CLASSIC_ART_MAIN = {
  commit: '3ed28e4',
  pictures: [
    'bear',
    'pirate',
    'lollipop',
    'boat',
    'plane',
    'apple',
    'fish',
    'ball',
    'house',
    'tree',
    'star',
    'flower',
    'car',
    'umbrella',
    'butterfly',
  ],
  back: '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" fill="none" stroke="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M0 16L16 0M0 40L40 0M0 64L64 0M24 64L64 24M48 64L64 48" stroke="#7aa3d0" stroke-width="5"></path><g fill="#ffdc79" stroke="#34334f" stroke-width="2"><ellipse cx="32" cy="41" rx="12" ry="10"></ellipse><circle cx="17" cy="27" r="5"></circle><circle cx="26.5" cy="19" r="5"></circle><circle cx="37.5" cy="19" r="5"></circle><circle cx="47" cy="27" r="5"></circle></g></svg>',
  faces: {
    bear: '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" fill="none" stroke="#34334f" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="16" cy="16" r="10" fill="#a96e45"></circle><circle cx="48" cy="16" r="10" fill="#a96e45"></circle><circle cx="16" cy="16" r="5" fill="#f1d4a4"></circle><circle cx="48" cy="16" r="5" fill="#f1d4a4"></circle><circle cx="32" cy="34" r="24" fill="#b87b4e"></circle><ellipse cx="32" cy="43" rx="13" ry="10" fill="#f1d4a4" stroke="none"></ellipse><g fill="#382a22" stroke="none"><circle cx="23" cy="31" r="3"></circle><circle cx="41" cy="31" r="3"></circle><ellipse cx="32" cy="39" rx="5" ry="3"></ellipse></g><path d="M32 42v4m-6 0q6 7 12 0"></path></svg>',
    pirate:
      '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" fill="none" stroke="#34334f" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M49 14l11 4-8 6 7 7-13-4" fill="#ef7770"></path><circle cx="10" cy="34" r="5" fill="#f1d4a4"></circle><circle cx="54" cy="34" r="5" fill="#f1d4a4"></circle><path d="M11 24h42v12c0 13-9 22-21 22S11 49 11 36z" fill="#f1d4a4"></path><path d="M10 25C9 2 54 2 54 25z" fill="#ef7770"></path><path d="M11 22h42"></path><circle cx="25" cy="14" r="3" fill="#ffdc79" stroke="none"></circle><path d="M13 27l35 10"></path><path d="M35 29h13v7q-7 10-13 0z" fill="#34334f"></path><circle cx="23" cy="34" r="3" fill="#34334f" stroke="none"></circle><path d="M25 45q7 8 14 0"></path></svg>',
    lollipop:
      '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" fill="none" stroke="#34334f" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M29 34h6v25h-6z" fill="#f1d4a4"></path><circle cx="32" cy="24" r="21" fill="#ffdc79"></circle><path d="M33 24c-6-5-10 5-3 8 12 5 19-12 7-18-17-8-29 15-14 25 6 4 14 3 20-1" stroke="#b63e45" stroke-width="4"></path></svg>',
    boat: '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" fill="none" stroke="#34334f" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M32 6v38"></path><path d="M28 10L9 36h19z" fill="#ffdc79"></path><path d="M36 15v21h18z" fill="#ef7770"></path><path d="M5 42h54L48 55H16z" fill="#8cc5ef"></path><path d="M22 48h20"></path><path d="M6 59q7 4 13 0m7 0q7 4 13 0m7 0q7 4 13 0" stroke="#356da6"></path></svg>',
    plane:
      '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" fill="none" stroke="#34334f" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M32 4c-4 0-5 7-5 12v7L5 36v7l22-7v13l-9 6v5l14-4 14 4v-5l-9-6V36l22 7v-7L37 23v-7c0-5-1-12-5-12z" fill="#8cc5ef"></path><path d="M29 17h6" stroke="#356da6" stroke-width="4"></path><path d="M32 28v16" stroke="#fffdf8"></path></svg>',
    apple:
      '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" fill="none" stroke="#34334f" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M32 19c-1-6 1-10 4-13"></path><path d="M35 13c5-6 13-6 16-3-4 6-11 7-16 3z" fill="#6cc070"></path><path d="M32 20c-8-6-25-5-25 14 0 14 10 25 18 25 3 0 5-2 7-2s4 2 7 2c8 0 18-11 18-25 0-19-17-20-25-14z" fill="#e0453a"></path><path d="M17 33q1-7 7-9" stroke="#fffdf8" stroke-width="3"></path></svg>',
    fish: '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" fill="none" stroke="#34334f" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17l14 15L5 47z" fill="#f59a3e"></path><path d="M30 20q4-10 14-7-1 6-8 9" fill="#f59a3e"></path><ellipse cx="35" cy="32" rx="23" ry="14" fill="#f59a3e"></ellipse><path d="M26 21q-5 11 0 22"></path><circle cx="47" cy="28" r="3" fill="#34334f" stroke="none"></circle><path d="M51 37q-3 3-7 2"></path></svg>',
    ball: '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" fill="none" stroke="#34334f" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="32" cy="32" r="26" fill="#fffdf8"></circle><path d="M32 23l9 6.5-3.4 10.5H26.4L23 29.5z" fill="#34334f"></path><path d="M32 23V7M41 29.5l15-4.5M37.6 40l9 12.5M26.4 40l-9 12.5M23 29.5L8 25"></path><path d="M24 8l8-1 8 1-8 6zM55 22l2 9-2 8-5-9zM9 22l-2 9 2 8 5-9z" fill="#34334f"></path><path d="M42 55l-10 3-10-3 10-4z" fill="#34334f"></path></svg>',
    house:
      '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" fill="none" stroke="#34334f" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M42 20V9h7v18" fill="#b5523b"></path><path d="M12 28h40v29H12z" fill="#fff3d3"></path><path d="M5 31L32 8l27 23z" fill="#b5523b"></path><path d="M27 41h10v16H27z" fill="#356da6"></path><path d="M16 35h8v8h-8zM40 35h8v8h-8z" fill="#8cc5ef"></path><path d="M4 57h56"></path></svg>',
    tree: '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" fill="none" stroke="#34334f" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M28 40h8v19h-8z" fill="#8a5a36"></path><path d="M17 45c-9 0-13-12-4-17-2-13 11-21 19-15 8-6 21 2 19 15 9 5 5 17-4 17z" fill="#4caf50"></path><circle cx="24" cy="30" r="2.5" fill="#e0453a" stroke="none"></circle><circle cx="40" cy="24" r="2.5" fill="#e0453a" stroke="none"></circle><circle cx="38" cy="37" r="2.5" fill="#e0453a" stroke="none"></circle><path d="M8 59h48"></path></svg>',
    star: '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" fill="none" stroke="#34334f" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M32 6l6.5 17.1 18.2.9-14.2 11.4 4.8 17.6L32 43l-15.3 10 4.8-17.6L7.3 24l18.2-.9z" fill="#ffc93c"></path></svg>',
    flower:
      '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" fill="none" stroke="#34334f" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M32 34v25" stroke="#3f8f46" stroke-width="3.5"></path><path d="M32 52c-9-1-13-7-13-11 7 0 12 4 13 11z" fill="#6cc070"></path><g fill="#f48fb1"><circle cx="32" cy="12" r="9"></circle><circle cx="43.4" cy="20.3" r="9"></circle><circle cx="39" cy="33.7" r="9"></circle><circle cx="25" cy="33.7" r="9"></circle><circle cx="20.6" cy="20.3" r="9"></circle></g><circle cx="32" cy="24" r="7" fill="#ffdc79"></circle></svg>',
    car: '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" fill="none" stroke="#34334f" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 46V35l8-3 8-12h21l10 12 7 3v11z" fill="#356da6"></path><path d="M23 24h7v8H17zM34 24h7l6 8H34z" fill="#e3f1ff"></path><path d="M55 38h4" stroke="#ffdc79" stroke-width="3.5"></path><circle cx="18" cy="47" r="7" fill="#34334f"></circle><circle cx="46" cy="47" r="7" fill="#34334f"></circle><circle cx="18" cy="47" r="2.5" fill="#fffdf8" stroke="none"></circle><circle cx="46" cy="47" r="2.5" fill="#fffdf8" stroke="none"></circle></svg>',
    umbrella:
      '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" fill="none" stroke="#34334f" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M32 31v20c0 7-9 7-9 0" stroke-width="3"></path><path d="M5 31C5 16 17 7 32 7s27 9 27 24c-4-4-10-4-13.5 0-3.5-4-9.5-4-13.5 0-4-4-10-4-13.5 0-3.5-4-9.5-4-13.5 0z" fill="#9b6bd6"></path><path d="M32 7c-6 6-8 15-6.5 24M32 7c6 6 8 15 6.5 24"></path><path d="M32 7V3"></path></svg>',
    butterfly:
      '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" fill="none" stroke="#34334f" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M30 30C22 9 3 9 5 24c1 9 13 11 25 6z" fill="#3bbfad"></path><path d="M34 30C42 9 61 9 59 24c-1 9-13 11-25 6z" fill="#3bbfad"></path><path d="M30 34c-12 0-21 10-15 18 5 6 13-3 15-18z" fill="#3bbfad"></path><path d="M34 34c12 0 21 10 15 18-5 6-13-3-15-18z" fill="#3bbfad"></path><circle cx="16" cy="21" r="3.5" fill="#ffdc79" stroke="none"></circle><circle cx="48" cy="21" r="3.5" fill="#ffdc79" stroke="none"></circle><path d="M32 21v29" stroke-width="5"></path><path d="M31 21q-3-9-9-12M33 21q3-9 9-12"></path></svg>',
  },
} as const;
