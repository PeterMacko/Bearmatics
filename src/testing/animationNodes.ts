// SCRUM-466: the top bar and the leaderboard show still honey pictures only.

/** Nothing moves: no animated class or inline animation anywhere in `root` (AC3). */
export function animationNodes(root: Element) {
  return [root, ...root.querySelectorAll('*')].filter(
    (el) =>
      /(^|\s)(anim|honey-anim|pop|flap|honey-bee-fly|drops-drop|flicker|warming)(\s|$)/.test(
        el.getAttribute('class') ?? '',
      ) || /animation/.test(el.getAttribute('style') ?? ''),
  );
}
