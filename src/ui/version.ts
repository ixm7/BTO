/**
 * Which build this page is running, and whether the site now serves a newer
 * one.
 *
 * A page keeps the code it loaded. A tab left open across a deploy runs the
 * old rules beside everyone else's new ones, and so does a tab Chrome restores
 * from its own cache when it reopens where it left off — closing the browser
 * is not enough. Every rule here is worked out separately in each browser, so
 * a page on old code disagrees with the rest, about when a tournament starts
 * among other things. The fix is to notice and reload.
 */
declare const __BUILD__: string;

/** This page's build: when it was made. 'dev' outside a build. */
export const BUILD: string = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';

/** The build the site serves now, if it is not this one; null if it is, or if nobody can say. */
export async function newerBuild(): Promise<string | null> {
  if (BUILD === 'dev') return null;
  try {
    const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const { build } = await res.json() as { build?: unknown };
    return typeof build === 'string' && build !== BUILD ? build : null;
  } catch { return null; }
}
