import type { FontContext, FontFace } from "../fonts/fonts.js";

export interface Line {
  text: string;
  width: number;
  /** Last line of a paragraph (never justified). */
  last: boolean;
  indent: number;
}

/**
 * Greedy line breaking with real font metrics. Explicit "\n" starts a new paragraph; words longer
 * than the line are broken by character. Trailing whitespace is not counted in line width.
 */
export function wrapText(
  text: string,
  maxWidth: number,
  fonts: FontContext,
  face: FontFace,
  size: number,
  letterSpacing: number,
  indent: number,
): Line[] {
  const measure = (s: string) => fonts.width(s, face, size, letterSpacing);
  const lines: Line[] = [];
  for (const para of text.replace(/\r\n?/g, "\n").split("\n")) {
    const tokens = para.split(/(\s+)/).filter((t) => t !== "");
    let cur = "";
    let first = true;
    const room = () => maxWidth - (first ? indent : 0);
    const push = (s: string) => {
      const t = s.trimEnd();
      lines.push({ text: t, width: measure(t), last: false, indent: first ? indent : 0 });
      first = false;
    };
    for (const tok of tokens) {
      const next = cur + tok;
      if (/^\s+$/.test(tok) || measure(next.trimEnd()) <= room() + 0.001) {
        cur = next;
        continue;
      }
      if (cur.trim() !== "") push(cur);
      // Break a word that does not fit on an empty line.
      let word = tok;
      // Binary search for the cut, bounded by how many of the narrowest glyph can fit, so a
      // 50k-character token costs O(n log n) instead of O(n²).
      const minChar = Math.max(0.01, Math.min(...[...new Set(word)].map((ch) => measure(ch))));
      while (word.length > 1) {
        // More than `cap` characters can never fit, so only short remainders need a full measure.
        const cap = Math.floor(room() / minChar) + 2;
        if (word.length <= cap && measure(word) <= room() + 0.001) break;
        let lo = 1;
        let hi = Math.min(word.length - 1, cap);
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          if (measure(word.slice(0, mid)) <= room() + 0.001) lo = mid;
          else hi = mid - 1;
        }
        push(word.slice(0, lo));
        word = word.slice(lo);
      }
      cur = word;
    }
    push(cur.trim() === "" ? "" : cur);
    lines[lines.length - 1]!.last = true;
  }
  return lines;
}

/** Shorten the final line so it fits with an ellipsis. */
export function ellipsize(
  line: Line,
  maxWidth: number,
  fonts: FontContext,
  face: FontFace,
  size: number,
  letterSpacing: number,
): Line {
  const measure = (s: string) => fonts.width(s, face, size, letterSpacing);
  let t = line.text;
  while (t.length > 0 && measure(t + "…") > maxWidth - line.indent) t = t.slice(0, -1);
  const text = t.trimEnd() + "…";
  return { ...line, text, width: measure(text), last: true };
}
