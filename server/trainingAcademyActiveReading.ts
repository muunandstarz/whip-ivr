/** Delivery-only pilot. Native lesson snapshots, versions and presenter stay untouched. */
export const ACTIVE_READING_PILOT = "f-klutch";

// Runs after native code in the same module's global lexical scope. No eval, network,
// new persistence or trust expansion. Presence is a short-lived host signal, not
// evidence of attention. Keep this plain JavaScript for both browser and DOM tests.
export const ACADEMY_ACTIVE_READING_SCRIPT = String.raw`
(() => {
  if (SINGLE?.id !== 'f-klutch' || EDITION !== 'trainee') return;
  const native = { setBeat, advance, gate, emit, confetti, show };
  const states = new Map();
  let frontier = -1, dead = false, active = false, hostActive = false;
  let hostAt = -Infinity, last = performance.now(), checkpoint = 0;
  let mode = 'read', speechRun = 0, speaking = false, utterance = null;
  let speechTimer = null, pendingComplete = null, finished = false;
  let refreshQueued = false;
  const listeners = [];
  // srcDoc has an about: URL, not the authenticated app origin. The app-owned
  // wrapper supplies this exact origin before any lesson script; direct HTTP
  // delivery retains its original origin check. Never trust a message's origin
  // as the configuration or accept a null/opaque host.
  const hostOrigin = (() => {
    try {
      const configured = document.querySelector('meta[name="whip-academy-host-origin"]')?.content;
      const url = new URL(configured || location.href);
      return /^(https?:)$/.test(url.protocol) && url.origin !== 'null' ? url.origin : null;
    } catch (_) { return null; }
  })();
  const listen = (target, type, fn, capture = false) => {
    target.addEventListener(type, fn, capture);
    listeners.push(() => target.removeEventListener(type, fn, capture));
  };
  const style = document.createElement('style');
  style.textContent = '#academy-reader{border:2px solid var(--accent);border-radius:14px;padding:16px;margin:0 0 22px;background:var(--surface);color:var(--fg)}#academy-reader h2{font-size:22px;margin:4px 0 10px}#academy-reader .reader-controls{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}#academy-reader button:disabled{opacity:.6;cursor:not-allowed}#academy-reader pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;margin:12px 0}#academy-reader details{max-height:280px;overflow:auto}#academy-reader p{font-size:14px;margin:6px 0}body.single .tools{grid-template-columns:repeat(auto-fit,minmax(min(250px,100%),1fr))}body.single .tool{min-width:0}';
  document.head.appendChild(style);
  const panel = document.createElement('section');
  panel.id = 'academy-reader';
  panel.setAttribute('aria-labelledby', 'academy-reader-title');
  panel.innerHTML = '<div class="eyebrow">Klutch training pilot · Read or listen</div><h2 id="academy-reader-title"></h2><p>Work through each section, then confirm you have read it. The minimum pace is based on the text; take longer whenever you need. Existing questions and activities still apply.</p><div class="reader-controls"><button type="button" class="btn" data-reader="read">Start Read</button><button type="button" class="btn" data-reader="listen">Listen</button><button type="button" class="btn" data-reader="pause" disabled>Pause</button><button type="button" class="btn" data-reader="replay">Replay audio</button><button type="button" class="btn pri" data-reader="continue" disabled>I have read · Continue</button></div><p data-reader="status" role="status" aria-live="polite"></p><p data-reader="pace"></p><details open><summary>Section transcript · accessible Read option</summary><pre data-reader="transcript"></pre></details><p>Browser read-aloud depends on browser, available voices and device/network settings; it may not work offline. Read uses the same minimum pace without audio. Pause or leave the visible lesson to stop the clock; resume explicitly on return. No camera or microphone is used. Timing and a quiz are not proof of attention, learning or certification.</p>';
  document.querySelector('#col').before(panel);
  const control = name => panel.querySelector('[data-reader="' + name + '"]');
  const status = text => { control('status').textContent = text; };
  const state = () => {
    if (!states.has(beat)) states.set(beat, { remaining: 8000, covered: false, nodes: new Map(), transcript: '' });
    return states.get(beat);
  };
  const presentNow = () => !dead && hostActive && performance.now() - hostAt < 2500 && document.visibilityState !== 'hidden';
  const activitiesLeft = root => root.querySelectorAll('.flip:not([data-seen]),.qz:not([data-done]),.pause.ans-host:not(.open):has(.ans)').length;
  const allActivitiesDone = () => !activitiesLeft(document.querySelector('#col'));
  const allCovered = () => frontier === beatsEl().length - 1 && allActivitiesDone();
  const stopSpeech = () => {
    speechRun++;
    speaking = false;
    clearTimeout(speechTimer);
    if (utterance) { utterance.onstart = utterance.onend = utterance.onerror = null; utterance = null; }
    try { window.speechSynthesis?.cancel(); } catch (_) {}
  };
  const pause = reason => {
    active = false;
    last = performance.now();
    stopSpeech();
    if (reason) status(reason);
    draw();
  };
  // Deliberately excludes trainer-only material, hidden feedback, unrevealed
  // answers and the non-visible face of a flip. Never inspect answer datasets.
  const readText = () => {
    const root = beatsEl()[beat];
    if (!root) return;
    const s = state(), lines = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walk.nextNode())) {
      const el = node.parentElement;
      if (!el || el.closest('script,style,.tronly,.talk,.trn,.tr,.phd,.miss,.ctl,.meta,.nav2,.trophy,[hidden],[aria-hidden="true"]')) continue;
      const flip = el.closest('.flip');
      if (flip && ((el.closest('.bk') && !flip.classList.contains('on')) || (el.closest('.fr2') && flip.classList.contains('on')))) continue;
      let visible = true;
      for (let p = el; p; p = p.parentElement) {
        const css = getComputedStyle(p);
        if (css.display === 'none' || css.visibility === 'hidden' || css.visibility === 'collapse') { visible = false; break; }
        if (p === root) break;
      }
      if (!visible) continue;
      let text = node.textContent.replace(/\s+/g, ' ').trim();
      if (el.matches('[data-n]')) text = el.dataset.n + (el.dataset.s || '');
      if (!text) continue;
      lines.push(text);
      let seen = s.nodes.get(node);
      if (!seen) { seen = new Set(); s.nodes.set(node, seen); }
      if (!seen.has(text)) {
        seen.add(text);
        if (!s.covered) s.remaining += text.split(/\s+/).length * (60000 / 180);
      }
    }
    const text = lines.join('\n');
    if (s.transcript !== text) {
      s.transcript = text;
      control('transcript').textContent = text;
      // A reveal changes what can be narrated; stop old speech rather than read
      // a stale answer or imply new material was heard.
      if (active && mode === 'listen') pause('Section changed. Select Listen to hear the updated transcript, or continue in Read.');
    }
  };
  function draw() {
    if (dead) return;
    const s = state(), left = activitiesLeft(beatsEl()[beat]);
    const ready = !s.covered && s.remaining <= 0 && !left && beat === frontier + 1;
    control('continue').disabled = !ready || !presentNow();
    control('continue').textContent = beat === beatsEl().length - 1 ? 'I have read · Finish pilot' : 'I have read · Continue';
    control('pause').disabled = !active;
    control('read').textContent = s.covered ? 'Read again' : active && mode === 'read' ? 'Reading' : 'Start / Resume Read';
    control('pace').textContent = s.covered ? 'Section covered. Backtracking does not relock it.' :
      Math.ceil(Math.max(0, s.remaining) / 1000) + ' seconds of minimum active pace remaining' +
      (left ? ' · Complete the section questions, flips or Show the answer activity.' : '') +
      (active ? '' : ' · Paused.');
    const next = document.querySelector('#bNext');
    if (next) next.disabled = !s.covered || gateLeft() > 0 || beat === beatsEl().length - 1;
  }
  const clock = () => {
    const now = performance.now(), delta = Math.max(0, now - last);
    last = now;
    if (active && !presentNow()) { pause('Paused while the lesson is away. Return, then choose Read or Listen to resume.'); return; }
    if (active && (mode === 'read' || speaking)) {
      // No catch-up after suspended/throttled execution; at most one normal tick.
      const credited = Math.min(delta, 400);
      state().remaining = Math.max(0, state().remaining - credited);
      checkpoint += credited;
      if (checkpoint >= 60000) { pause('Take a moment. Choose Read or Listen to continue this section.'); return; }
      if (state().remaining <= 0 && mode === 'read') pause('Minimum pace reached. Finish any activity, then confirm you have read the section.');
    }
    draw();
  };
  const begin = nextMode => {
    if (!presentNow()) { pause('Keep the lesson visible in the active window, then choose Read or Listen.'); return false; }
    stopSpeech();
    readText();
    mode = nextMode;
    active = true;
    last = performance.now();
    checkpoint = 0;
    status(nextMode === 'read' ? 'Read the section and transcript at your own pace. Nothing advances automatically.' : 'Starting browser read-aloud. Nothing advances automatically.');
    draw();
    return true;
  };
  const speechFailed = () => pause('Browser read-aloud is unavailable or stopped. Nothing was completed. Choose Read to continue with the same remaining pace, or retry Listen.');
  const startSpeech = () => {
    if (!begin('listen')) return;
    if (!window.speechSynthesis || typeof window.SpeechSynthesisUtterance !== 'function') { speechFailed(); return; }
    const chunks = state().transcript.match(/[^\n.!?]{1,220}(?:[.!?]+|\n|$)|[^\n.!?]{1,220}/g) || [];
    const run = speechRun;
    let index = 0;
    const next = () => {
      if (dead || run !== speechRun || !active) return;
      if (!presentNow()) { pause('Paused while the lesson is away. Resume explicitly when you return.'); return; }
      if (index >= chunks.length) { pause('Audio finished. If minimum pace remains, choose Read or replay Listen. Confirm the section yourself when ready.'); return; }
      try {
        const u = new window.SpeechSynthesisUtterance(chunks[index++].trim());
        utterance = u;
        u.lang = document.documentElement.lang || 'en';
        const valid = () => !dead && run === speechRun && active;
        speechTimer = setTimeout(() => { if (valid()) speechFailed(); }, 5000);
        u.onstart = () => {
          if (!valid()) return;
          clearTimeout(speechTimer);
          if (!presentNow()) { pause('Paused while the lesson is away. Resume explicitly when you return.'); return; }
          speaking = true;
          last = performance.now();
          status('Listening · Pause stops playback and the pace clock. Replay starts this transcript again.');
          speechTimer = setTimeout(() => { if (valid()) speechFailed(); }, 30000);
        };
        u.onend = () => { if (!valid()) return; clock(); speaking = false; clearTimeout(speechTimer); next(); };
        u.onerror = () => { if (valid()) speechFailed(); };
        window.speechSynthesis.speak(u);
      } catch (_) { speechFailed(); }
    };
    next();
  };
  const enter = () => {
    active = false;
    stopSpeech();
    last = performance.now();
    checkpoint = 0;
    const root = beatsEl()[beat];
    if (root.querySelector('.fin .eyebrow') && !finished) root.querySelector('.fin .eyebrow').textContent = 'Review and finish';
    const title = root.querySelector('h2,h1,.qq,.q');
    document.querySelector('#academy-reader-title').textContent = 'Section ' + (beat + 1) + ' of ' + beatsEl().length + ' · ' + (title?.textContent || cur().title);
    readText();
    status(state().covered ? 'Previously covered section. You may review or continue.' : 'Choose Read or Listen to begin this section.');
    draw();
  };
  gate = function () { native.gate(); draw(); };
  advance = function () {
    if (dead || !state().covered || activitiesLeft(beatsEl()[beat])) { draw(); return; }
    native.advance();
  };
  setBeat = function (i, fresh) {
    if (dead || !Number.isInteger(i) || i < 0 || i >= beatsEl().length) return;
    if (i > frontier + 1 || (i > beat && i > frontier && !state().covered)) { draw(); return; }
    if (i === beat) { draw(); return; }
    pause();
    native.setBeat(i, false);
    enter();
  };
  emit = function (type, extra) {
    if (dead) return;
    if (type === 'complete') {
      if (!allCovered()) {
        if (beat === beatsEl().length - 1 && frontier === beat - 1 && allActivitiesDone()) pendingComplete = extra;
        return;
      }
      if (finished) return;
      finished = true;
    }
    if (type === 'navigate' && !finished) return;
    native.emit(type, extra);
  };
  confetti = function () { if (finished) native.confetti(); };
  // Native hash/search rebuilding would reset question state but retain closures.
  // A clean attempt comes only from the authenticated player's restart/unmount.
  show = function () {};
  document.querySelector('#bNext').onclick = () => advance();
  control('read').onclick = () => begin('read');
  control('listen').onclick = startSpeech;
  control('replay').onclick = startSpeech;
  control('pause').onclick = () => { clock(); pause('Paused. Choose Read or Listen to resume.'); };
  control('continue').onclick = () => {
    clock();
    readText();
    const s = state();
    if (!presentNow() || s.remaining > 0 || activitiesLeft(beatsEl()[beat]) || beat !== frontier + 1) return;
    s.covered = true;
    frontier = beat;
    pause('Section covered.');
    if (allCovered() && pendingComplete) {
      const score = pendingComplete; pendingComplete = null;
      emit('complete', score);
      native.confetti();
      const eyebrow = beatsEl()[beat].querySelector('.fin .eyebrow');
      if (eyebrow) eyebrow.textContent = 'Module complete';
      status('Pilot finished. Claims Desk will confirm whether the result was saved.');
    } else advance();
  };
  listen(window, 'message', event => {
    const d = event.data;
    if (!hostOrigin || event.source !== window.parent || event.origin !== hostOrigin || !d ||
      d.source !== 'whip-claims-academy-host' || d.version !== 1 || d.module !== SINGLE.id ||
      Object.keys(d).some(k => !['source','version','module','type','active'].includes(k))) return;
    if (d.type === 'shutdown' && !Object.hasOwn(d, 'active')) { cleanup(); return; }
    if (d.type !== 'presence' || typeof d.active !== 'boolean') return;
    hostAt = performance.now();
    hostActive = d.active;
    if (!hostActive) pause('Paused while the lesson is away. Return, then choose Read or Listen to resume.');
    else draw();
  });
  listen(document, 'visibilitychange', () => { if (document.visibilityState === 'hidden') pause('Tab hidden. Resume Read or Listen when you return.'); });
  // Parent reports top-window focus. An iframe's own blur can mean a normal
  // focus transfer to the host toolbar, not an away window; do not use it.
  listen(window, 'keydown', e => {
    const target = e.target;
    if (target?.closest?.('#academy-reader') || /INPUT|TEXTAREA|SELECT|BUTTON/.test(target?.tagName || '') || target?.isContentEditable) {
      e.stopImmediatePropagation();
      return;
    }
    if (['p','P','n','N','t','T'].includes(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  listen(document, 'click', e => {
    if (e.target?.closest?.('a[data-nav]') && !finished) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  const observer = new MutationObserver(() => {
    if (refreshQueued || dead) return;
    refreshQueued = true;
    queueMicrotask(() => { refreshQueued = false; if (!dead) { readText(); draw(); } });
  });
  observer.observe(document.querySelector('#col'), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class','hidden','style','data-done','data-seen'] });
  const timer = setInterval(clock, 250);
  const cleanup = () => {
    if (dead) return;
    dead = true; active = false; stopSpeech(); clearInterval(timer); observer.disconnect();
    listeners.splice(0).forEach(remove => remove());
    pendingComplete = null;
  };
  listen(window, 'pagehide', cleanup);
  listen(window, 'unload', cleanup);
  enter();
})();
`;

export function enhanceAcademyLessonDelivery(id: string, html: string): string {
  if (id !== ACTIVE_READING_PILOT) return html;
  const end = html.lastIndexOf("</script>");
  if (end < 0) throw new Error("Academy pilot native runtime missing");
  // Add to the existing native script, before its closing tag: same lexical
  // scope, no second document, CSP exception or rewritten content snapshot.
  return html.slice(0, end) + "\n" + ACADEMY_ACTIVE_READING_SCRIPT + html.slice(end);
}
