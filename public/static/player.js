/* Mycel's player: one queue, one audio element and one bar, for an artist's site (app.js) and for Mycel's own site,
   which takes this file from the framework. Loaded before the page's own script. It knows nothing about the page: the
   page hands it the bar's elements and a few functions, and keeps what only it has (where a track's sound comes from,
   what the bar says, what plays after the last track).

   mycelPlayer({
     el:      { wave, play, prev, next, go, shuf, cur, dur }   the bar's elements; go, shuf, prev, next, cur, dur may be missing
     icon:    name => Node            'play' and 'pause', drawn by the page
     src:     track => address        where the sound of a track comes from
     show:    track => { title, artist, album, art }   the page fills its bar; the answer goes to the lock screen
     before:  track => false          optional; false means the page plays this one itself (an embedded player)
     state:   () => {}                optional; something changed (playing, paused, another track). Without it: syncPlay()
     marks:   track => [{ at }]       optional; small markers on the waveform
     ended:   () => {}                optional; a track played to its end
     bag:     skip => Promise<[track]>   everything shuffle may play, shuffled, without the ids in skip
     after:   ctx => Promise<{ list, say } | null>   keep playing: what follows the release ctx
     release: ctx => Promise<[track] | null>         the tracks of the release ctx (shuffle switched off)
     modes:   () => {}                optional; keep playing or shuffle changed
     say:     text => {}              a short message to the listener
     store:   { get(key, fallback), set(key, value) }   what is remembered in this browser
   })
   A track is { id, title, duration, peaks?, _ctx? }; with _ctx it brings its own release along (shuffle, keep playing). */

const fmtTime = s => { s = Math.round(s || 0); const m = Math.floor(s / 60); return (m >= 60 ? Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };

function mycelPlayer(o) {
  const fin = v => Number.isFinite(v) && v > 0 ? v : 0;   // a length or time that is a real number, else 0
  const el = o.el, say = o.say || (() => {}), store = o.store || { get: (k, d) => d, set() {} };
  /* The sound comes from one "engine" at a time: our own audio element, or an engine the page puts in its place (an
     embedded player that the bar remote-controls). Starting anything stops whatever played before. */
  const A = new Audio(); A.preload = 'metadata';
  /* iPhone: tell iOS this is music playback, so it keeps playing with the screen locked and ignores the silent switch
     (Safari 16.4+); and keep the element in the page, which iOS's home-screen apps handle more reliably */
  const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
  A.setAttribute('playsinline', ''); A.hidden = true; document.body.append(A);
  const Q = { list: [], i: -1, ctx: null };
  const cur = () => Q.list[Q.i];
  /* the playing track's waveform (0–100 a point, as drawn in the bar), for designs that move with the sound
     (looks/base.js, level): read from what the page already has, never from the audio itself */
  A.mycelPeaks = () => { const t = cur(); return t && !t.remote && t.peaks?.length ? t.peaks : null; };
  const native = {
    kind: 'audio',
    get paused() { return A.paused; }, play() { A.play().catch(() => {}); }, pause() { A.pause(); },
    /* while a file loads, Safari can report its length as Infinity (or NaN): then the length the page knows counts, and a
       seek to a time that is not a number is ignored instead of throwing */
    get time() { return A.currentTime; }, get dur() { return fin(A.duration) || cur()?.duration || 0; }, seek(s) { if (Number.isFinite(s)) A.currentTime = s; },
  };
  let E = native;
  function syncPlay() {
    const want = E.paused ? 'play' : 'pause';
    if (el.play.dataset.icon !== want) { el.play.dataset.icon = want; el.play.replaceChildren(o.icon(want)); el.play.setAttribute('aria-label', E.paused ? 'Play' : 'Pause'); }
  }
  const state = () => o.state ? o.state() : syncPlay();
  const onEngine = () => { state(); if (!E.paused) tick(); };
  const lockScreen = m => { if (m && 'mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: m.title, artist: m.artist || '', album: m.album || '', artwork: m.art ? [{ src: m.art, sizes: '512x512', type: 'image/jpeg' }] : [] }); };

  function load() {
    const t = cur(); if (!t) return;
    if (t._ctx) Q.ctx = t._ctx;   // keep playing / shuffle: each track brings its own release (cover, link, access)
    if (o.before && o.before(t) === false) return;
    E = native;
    A.src = o.src(t);
    A.play().catch(() => {});
    lockScreen(o.show(t));
    state(); drawWave();
  }
  const step = d => { const n = Q.i + d; if (n >= 0 && n < Q.list.length) { Q.i = n; load(); } else if (d > 0 && n >= Q.list.length && (PM.go || PM.shuf)) onward(); };

  /* After the last track. "Keep playing" (on unless you switch it off) goes to what the page says comes next;
     "shuffle" plays everything the page offers in random order. */
  /* keep playing is on at every visit (switching it off lasts for this visit only); shuffle and mixes are remembered */
  const PM = { go: true, shuf: store.get('pmShuf', false), mixes: store.get('pmMixes', false) };
  async function onward() {
    try {
      if (PM.shuf) { const bag = await o.bag(); if (!bag.length) return; Q.list = bag; Q.i = 0; return load(); }
      const n = await o.after(cur()?._ctx || Q.ctx); if (!n || !n.list.length) return;
      Q.list = n.list; Q.i = 0; load(); if (n.say) say(n.say);
    } catch {}
  }
  function syncModes() {
    for (const [b, on] of [[el.go, PM.go], [el.shuf, PM.shuf]]) if (b) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    if (el.go) el.go.title = PM.go ? 'Keep playing is on: when a release ends, the next one starts' : 'Keep playing is off: the music stops at the end of a release';
    if (el.shuf) el.shuf.title = PM.shuf ? `Shuffle is on: random across all the music${PM.mixes ? ', mixes included' : ''}` : 'Shuffle all the music';
    o.modes?.();
  }
  async function setShuffle(on) {
    PM.shuf = on; store.set('pmShuf', on); syncModes();
    const t = cur(); if (!t) return;
    try {
      if (on) { Q.list = [t, ...await o.bag([t.id])]; Q.i = 0; say(PM.mixes ? 'Shuffle: everything, mixes too' : 'Shuffle: everything'); }
      else { const l = await o.release(t._ctx || Q.ctx); if (l) { Q.list = l; Q.i = Math.max(0, Q.list.findIndex(x => x.id === t.id)); } say('Shuffle off'); }
    } catch {}
  }
  async function shuffleAll() {
    PM.shuf = true; store.set('pmShuf', true); syncModes();
    try { const bag = await o.bag(); if (!bag.length) return say('Nothing to play yet'); Q.list = bag; Q.i = 0; load(); } catch (e) { say(e.message); }
  }

  function drawWave() {
    const c = el.wave, t = cur(); if (!t || !c.clientWidth) return;
    const dpr = window.devicePixelRatio || 1, w = c.clientWidth, hgt = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(hgt * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(hgt * dpr); }
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, hgt);
    const cs = getComputedStyle(document.documentElement), css = { on: cs.getPropertyValue('--wave-on').trim(), off: cs.getPropertyValue('--wave').trim() };
    const dur = fin(E.dur) || fin(t.duration), prog = dur ? Math.min(1, fin(E.time) / dur) : 0;
    if (!t.peaks?.length) {  // no waveform (an embedded source, or a track whose waveform the page doesn't have): a plain progress line
      g.fillStyle = css.off; g.fillRect(0, hgt / 2 - 1, w, 2);
      g.fillStyle = css.on; g.fillRect(0, hgt / 2 - 1, w * prog, 2); g.fillRect(w * prog - 1, hgt / 2 - 6, 2, 12);
    } else {
      const n = Math.floor(w / 3), pk = t.peaks;
      for (let i = 0; i < n; i++) {
        const bh = Math.max(2, pk[Math.floor(i / n * pk.length)] / 100 * (hgt - 10));
        g.fillStyle = i / n < prog ? css.on : css.off;
        g.fillRect(i * 3, (hgt - bh) / 2, 2, bh);
      }
    }
    const ns = dur && o.marks ? o.marks(t) : [];
    if (ns.length) {   // timestamped notes: a small accent marker at the top of the waveform
      g.fillStyle = cs.getPropertyValue('--acc').trim();
      for (const n of ns) { const x = Math.round(n.at / dur * w); g.beginPath(); g.moveTo(x - 4, 0); g.lineTo(x + 4, 0); g.lineTo(x, 6); g.closePath(); g.fill(); g.fillRect(x - .5, 0, 1, hgt); }
    }
    if (el.cur) el.cur.textContent = fmtTime(E.time); if (el.dur) el.dur.textContent = fmtTime(dur);
  }
  function tick() { drawWave(); if (!E.paused) requestAnimationFrame(tick); }

  A.addEventListener('play', () => { if (E === native) onEngine(); });
  A.addEventListener('pause', () => { if (E === native) state(); });
  /* iPhone, screen locked (above all the home-screen app): once a track has ended, iOS shuts the sound off and the next
     track "plays" in silence. So the next track starts a moment before the end, while the sound is still on; and coming
     back to the app, a track that claims to play but doesn't move is restarted where it is. */
  let ending = false;
  const finish = () => { if (ending) return; ending = true; o.ended?.(); if (E === native) step(1); setTimeout(() => { ending = false; }, 1500); };
  const hasNext = () => Q.i + 1 < Q.list.length || PM.go || PM.shuf;
  A.addEventListener('timeupdate', () => { if (E === native && document.hidden && A.duration > 5 && A.duration - A.currentTime < .4 && !A.paused && hasNext()) finish(); });
  A.addEventListener('ended', finish);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || E !== native || A.paused || !A.src) return;
    const at = A.currentTime;
    setTimeout(() => { if (!A.paused && A.currentTime === at) { const src = A.src; A.src = src; A.currentTime = at; A.play().catch(() => {}); } }, 1200);
  });
  if ('mediaSession' in navigator) { A.addEventListener('play', () => { navigator.mediaSession.playbackState = 'playing'; }); A.addEventListener('pause', () => { navigator.mediaSession.playbackState = 'paused'; }); }
  A.addEventListener('loadedmetadata', drawWave);
  A.addEventListener('seeked', drawWave);

  el.play.onclick = () => E.paused ? E.play() : E.pause();
  if (el.prev) el.prev.onclick = () => E.time > 3 ? E.seek(0) : step(-1);
  if (el.next) el.next.onclick = () => step(1);
  if (el.go) el.go.onclick = () => { PM.go = !PM.go; syncModes(); say(PM.go ? 'Keep playing: on' : 'Keep playing: off'); };
  if (el.shuf) el.shuf.onclick = () => setShuffle(!PM.shuf);
  {
    const c = el.wave; let seeking = false;
    const seek = e => { const r = c.getBoundingClientRect(), d = fin(E.dur) || fin(cur()?.duration); if (d) E.seek(Math.min(d - .1, Math.max(0, (e.clientX - r.left) / r.width * d))); drawWave(); };
    c.addEventListener('pointerdown', e => { seeking = true; c.setPointerCapture(e.pointerId); seek(e); });
    c.addEventListener('pointermove', e => seeking && seek(e));
    c.addEventListener('pointerup', () => seeking = false);
    c.addEventListener('pointercancel', () => seeking = false);
    window.addEventListener('resize', drawWave);
  }
  /* the keyboard, away from fields and buttons: space plays and pauses, the arrows jump ten seconds */
  document.addEventListener('keydown', e => {
    if (e.target.closest('input,textarea,select,button,a') || !cur() || e.metaKey || e.ctrlKey) return;
    if (e.key === ' ') { e.preventDefault(); el.play.click(); }
    if (e.key === 'ArrowRight') E.seek(E.time + 10);
    if (e.key === 'ArrowLeft') E.seek(Math.max(0, E.time - 10));
  });
  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    ms.setActionHandler('previoustrack', () => step(-1)); ms.setActionHandler('nexttrack', () => step(1));
    ms.setActionHandler('play', () => E.play()); ms.setActionHandler('pause', () => E.pause());
    try { ms.setActionHandler('seekto', e => E.seek(e.seekTime)); } catch {}
  }

  return { A, Q, PM, IOS, native, cur, load, step, onEngine, syncPlay, syncModes, setShuffle, shuffleAll, drawWave, lockScreen,
    get E() { return E; }, set E(e) { E = e; } };
}
