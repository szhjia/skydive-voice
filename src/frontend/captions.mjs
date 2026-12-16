// The data channel can deliver a complete transcript before the first local
// audio frame. Pace the visible prefix in seconds of detected audio instead.
const graphemes = Intl.Segmenter && new Intl.Segmenter('en', {granularity:'grapheme'});
const word = /[\p{Script=Latin}\p{Number}][\p{Script=Latin}\p{Number}\p{Mark}]*(?:['’][\p{Script=Latin}]+)*/uy;
const trailing = /[\s,.!?;:，。！？、；：…]*/uy;

export class PlaybackCaption {
  constructor(script) {
    this.script = script.trim();
    this.transcript = '';
    this.elapsed = this.next = this.end = 0;
    this.visible = '';
  }

  update(text, final = false) {
    if (this.final || typeof text !== 'string') return;
    this.transcript = (final ? text : this.transcript + text).slice(0,12000);
    this.final = final;
  }

  frame(now, audible, drained) {
    if (audible && this.last != null) this.elapsed += Math.max(0, now - this.last);
    this.last = audible ? now : null;
    // Hold through pauses. At the quiet tail, show any remaining words before
    // the session clears the row, without changing its completion deadline.
    if (audible) this.lastSound = now;
    if (!audible && !(drained && now - this.lastSound >= 0.25)) return this.visible;

    const text = this.transcript.trim() || this.script;
    // A late, matching transcript prefix need not erase words already shown.
    if (!this.final && this.visible.startsWith(text)) return this.visible;
    if (!audible) {
      this.end = text.length;
      this.visible = text;
      return text;
    }
    if (!text.startsWith(this.visible)) {
      this.end = this.next = 0;
    } else if (this.partial && this.end < text.length) {
      // A delta can extend the last word. Re-read it at its original time.
      this.end = this.lastStart;
      this.next = this.lastAt;
    }
    while (this.end < text.length && this.elapsed >= this.next) {
      this.lastStart = this.end;
      this.lastAt = this.next;
      word.lastIndex = this.end;
      const token = word.exec(text)?.[0];
      const unit = token ?? graphemes?.segment(text).containing?.(this.end)?.segment
        ?? String.fromCodePoint(text.codePointAt(this.end));
      trailing.lastIndex = this.end + unit.length;
      const punctuation = trailing.exec(text)[0];
      this.end = trailing.lastIndex;
      // Approximate reading speed. Keep Latin words and composed glyphs intact.
      this.next += token ? Math.min(0.75, 0.13 + 0.045 * token.length) : 0.18;
      if (/[.!?。！？…]/.test(punctuation)) this.next += 0.12;
    }
    this.partial = this.end === text.length;
    this.visible = text.slice(0, this.end);
    return this.visible;
  }
}

export function bindCaptions(doc) {
  const line = doc.getElementById('sample');
  const wave = doc.getElementById('wave');
  const idle = wave.getAttribute('d');
  const levels = Array(6).fill(0);
  const reduced = doc.defaultView?.matchMedia('(prefers-reduced-motion: reduce)');

  function display(text) {
    if (line.textContent === text) return;
    line.textContent = text;
    line.scrollLeft = line.scrollWidth;
    line.dataset.clipped = String(line.scrollLeft > 0);
  }

  return {
    reset(greeting) {
      levels.fill(0);
      wave.setAttribute('d', idle);
      line.dataset.active = 'false';
      display(greeting);
    },
    frame(text, level) {
      if (line.dataset.active !== 'true') line.dataset.active = 'true';
      display(text);
      if (reduced?.matches) {
        wave.setAttribute('d', idle);
        return;
      }
      // A short history of measured RMS levels, newest at the right.
      levels.shift();
      levels.push(Math.min(1, Math.sqrt(level * 6)));
      wave.setAttribute('d', levels.map((value, i) => {
        const height = 2 + Math.round(18 * value);
        return `M${2 + i * 4} ${12 - height / 2}v${height}`;
      }).join(''));
    }
  };
}
