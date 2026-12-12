/**
 * CPU time spent in character animation updates (mixer evaluation and skeleton pose), summed
 * over every character. Read by review captures through window.__jade.anim; costs one
 * performance.now() pair per character per frame.
 */
export const animCost = { ms: 0, calls: 0 };
