// A small wrapper around the browser's speech recognition. It keeps listening
// until told to stop, even though browsers like to end sessions early.

export function createVoice({ onInterim, onFinal, onStatus }) {
  const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  let rec = null, wanted = false, blocked = null, heard = false, quickEnds = 0, startedAt = 0, drained = null;

  const settle = () => { const done = drained; drained = null; done?.(); };

  function block(reason) {
    blocked = reason;
    wanted = false;
    onStatus('blocked', reason);
  }

  function open() {
    const mine = rec = new Recognition();
    mine.lang = 'en-US';
    mine.continuous = true;
    mine.interimResults = true;
    mine.maxAlternatives = 4;
    startedAt = Date.now();
    mine.onstart = () => mine === rec && onStatus('listening');
    mine.onresult = event => {
      if (mine !== rec) return;
      quickEnds = 0;
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) onFinal(Array.from(result, alt => alt.transcript));
        else interim += result[0].transcript + ' ';
      }
      if (mine !== rec) return;
      heard = !!interim.trim();
      if (heard) onInterim(interim.trim());
      else if (drained) settle();
    };
    mine.onerror = event => {
      if (mine !== rec) return;
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') block('Microphone access is off.');
      else if (event.error === 'audio-capture') block('No microphone found.');
      else if (event.error === 'network') block('The speech service could not be reached.');
    };
    mine.onend = () => {
      if (mine !== rec) return;
      rec = null;
      heard = false;
      settle();
      if (!wanted) return;
      // Give up if sessions keep dying at once, so this cannot spin forever.
      quickEnds = Date.now() - startedAt < 500 ? quickEnds + 1 : 0;
      if (quickEnds >= 5) block('Voice input keeps stopping.');
      else setTimeout(() => wanted && !rec && open(), 120);
    };
    try { mine.start(); } catch { rec = null; block('Voice input could not start.'); }
  }

  return {
    supported: !!Recognition,
    get blocked() { return blocked; },
    get active() { return wanted; },
    /** Call from a tap, so the browser may ask for the microphone. */
    start() {
      if (!Recognition || blocked || wanted) return;
      wanted = true;
      quickEnds = 0;
      if (!rec) open();
    },
    /** Stop now and drop anything half heard. */
    cancel() {
      wanted = false;
      heard = false;
      const old = rec;
      rec = null;
      settle();
      try { old?.abort(); } catch { /* already stopped */ }
    },
    /** Stop listening, but wait up to `ms` for a phrase already being heard. */
    finish(ms) {
      wanted = false;
      if (!rec || !heard) { this.cancel(); return Promise.resolve(); }
      return new Promise(resolve => {
        drained = resolve;
        setTimeout(settle, ms);
        try { rec.stop(); } catch { settle(); }
      }).then(() => this.cancel());
    },
    /** Let the player try again after fixing a permission. */
    reset() { blocked = null; },
  };
}
