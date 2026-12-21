/**
 * One Bridge Break per browser.
 *
 * Every tab in a browser is the same player: they share the settings, and so
 * the key that says who that player is. A second tab is therefore a second
 * copy of the player, and when a tournament starts every tab used to be taken
 * to the table. A copy left in the background could end up running the table
 * while the person played in the tab in front of them, and their cards went
 * nowhere.
 *
 * So before anything else loads, the tab asks the browser for a lock held for
 * as long as the tab is open. The first tab gets it and starts as usual. Any
 * other tab gets a page saying where Bridge Break already is, and nothing more:
 * it reads no list and joins no table. It takes over by itself when the other
 * tab closes, and a button takes over at once, for the tab you cannot find;
 * the tab it is taken from drops out of any table and shows the same page.
 *
 * A browser without locks (old ones only) starts every tab, as before.
 */

const LOCK = 'bridgebreak:tab';

let started = false;
function start(): void {
  if (started) return;
  started = true;
  document.getElementById('app')!.replaceChildren();
  import('./main').then(() => {
    try { sessionStorage.removeItem(RETRIED); } catch { /* storage blocked */ }
  }, couldNotLoad);
}

/*
 * A page the browser kept from before a deploy, restored when the tab or the
 * browser reopens, asks for the rest of the app by the old build's file
 * names. Should one be gone, the import fails without a word and the page
 * stays blank. Reloading fetches the current page, which names files that
 * are there: done once by itself, and offered after that rather than tried
 * over and over.
 */
const RETRIED = 'bridgebreak:reloaded-after-failed-load';

function couldNotLoad(): void {
  let tried = false;
  try {
    tried = sessionStorage.getItem(RETRIED) !== null;
    if (!tried) sessionStorage.setItem(RETRIED, String(Date.now()));
  } catch { tried = true; /* storage blocked: no way to tell, so do not loop */ }
  if (!tried) { location.reload(); return; }
  const wrap = document.createElement('div');
  wrap.style.cssText = 'max-width:34rem;margin:12vh auto;padding:0 20px;text-align:center';
  const text = document.createElement('p');
  text.textContent = 'Bridge Break could not finish loading. Check the connection, then reload.';
  const again = document.createElement('button');
  again.type = 'button';
  again.textContent = 'Reload';
  again.onclick = () => location.reload();
  wrap.append(text, again);
  document.getElementById('app')!.replaceChildren(wrap);
}

/** Hold the lock until the tab closes; if another tab takes it, step aside. */
function hold(lock: Lock | null): Promise<void> {
  if (!lock) return Promise.resolve();
  start();
  return new Promise<void>(() => { /* held for the life of the tab */ });
}

/* A held lock is only ever lost to another tab pressing its button. */
function steppedAside(): void {
  /* Reloading is the clean way out: the page leaves its table as it unloads,
     every timer stops, and on the way back in it finds the lock taken. */
  location.reload();
}

function waitingPage(): void {
  const app = document.getElementById('app')!;
  const wrap = document.createElement('div');
  wrap.style.cssText = 'max-width:34rem;margin:12vh auto;padding:0 20px;text-align:center';
  const title = document.createElement('h1');
  title.textContent = 'Bridge Break is already open in another tab';
  title.style.cssText = 'font-size:1.5rem;margin:0 0 .75rem';
  const text = document.createElement('p');
  text.textContent = 'Every tab in this browser is the same player, so Bridge Break runs in one at a time. '
    + 'Use the other tab, or bring the table here.';
  text.style.cssText = 'margin:0 0 1.5rem;line-height:1.5';
  const take = document.createElement('button');
  take.type = 'button';
  take.className = 'primary';
  take.textContent = 'Use this tab instead';
  take.onclick = () => {
    take.disabled = true;
    navigator.locks.request(LOCK, { steal: true }, hold).catch(steppedAside);
  };
  const after = document.createElement('p');
  after.textContent = 'If you close the other tab, this one starts by itself.';
  after.style.cssText = 'margin:1.25rem 0 0;font-size:.9rem;opacity:.7';
  wrap.append(title, text, take, after);
  app.replaceChildren(wrap);
  document.title = 'Bridge Break — open in another tab';
}

if (!('locks' in navigator) || !navigator.locks) {
  start();
} else {
  void navigator.locks.request(LOCK, { ifAvailable: true }, (lock) => {
    if (lock) return hold(lock);
    waitingPage();
    /* In line for the lock: when the other tab closes, start here. */
    navigator.locks.request(LOCK, hold).catch(steppedAside);
    return undefined;
  }).catch(steppedAside);
}
