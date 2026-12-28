// scripts/build-skill-validator.ts
import { readFileSync } from "node:fs";

// src/v2/ticks.ts
var TICKS_PER_BEAT = 6720;
var PX_PER_BEAT_DEFAULT = 62.4;
var DURATION_TICKS = {
  whole: 26880,
  half: 13440,
  quarter: 6720,
  eighth: 3360,
  sixteenth: 1680,
  thirtySecond: 840,
  /** 1/3 拍，三连音成员 */
  tripletThird: 2240,
  /** 1/5 拍，五连音成员 */
  quintupletFifth: 1344,
  /** 1/6 拍，六连音成员 */
  sextupletSixth: 1120,
  /** 1/7 拍，七连音成员 */
  septupletSeventh: 960
};
var DIVISION_TICKS = {
  1: 6720,
  2: 3360,
  3: 2240,
  4: 1680,
  5: 1344,
  6: 1120,
  7: 960,
  8: 840
};
var TICK_DIVISIONS = {
  6720: 1,
  3360: 2,
  2240: 3,
  1680: 4,
  1344: 5,
  1120: 6,
  960: 7,
  840: 8
};
var MAX_TUPLET_NOTES = 32;
var MAX_TUPLET_SPAN_BEATS = 8;
var MAX_DIVISION = Math.max(...Object.values(TICK_DIVISIONS));
var BASE_DURATIONS = [26880, 13440, 6720, 3360, 1680, 840];
function tupletTickAt(totalTicks, n, index) {
  if (!Number.isInteger(totalTicks) || totalTicks <= 0 || !Number.isInteger(n) || n < 1) return 0;
  const base = Math.floor(totalTicks / n);
  const rem = totalTicks - base * n;
  return base + (index < rem ? 1 : 0);
}
function isUniformTupletTicks(totalTicks, n, ticks) {
  if (!Number.isInteger(totalTicks) || totalTicks <= 0 || !Number.isInteger(n) || n < 2 || ticks.length !== n) return false;
  for (let i = 0; i < n; i += 1) {
    if (ticks[i] !== tupletTickAt(totalTicks, n, i)) return false;
  }
  return true;
}
function withDots(base, dots) {
  if (dots === 0) return base;
  return Math.round(base * (dots === 1 ? 1.5 : 1.75));
}
function decodeDslDuration(ticks, dot) {
  if (!(ticks > 0)) return null;
  const factor = dot === 0 ? 1 : dot === 1 ? 1.5 : 1.75;
  const maxDashes = Math.floor(ticks / TICKS_PER_BEAT);
  for (let d = 0; d <= maxDashes; d += 1) {
    const base = (ticks - d * TICKS_PER_BEAT) / factor;
    if (base <= 0 || base > TICKS_PER_BEAT || !Number.isInteger(base)) continue;
    if (TICK_DIVISIONS[base] === void 0) continue;
    return { dot, dashes: d, base };
  }
  return null;
}
function normalizeDslDuration(ticks, dot) {
  const exact = decodeDslDuration(ticks, dot);
  if (exact) return exact;
  for (const d of [0, 1, 2]) {
    const shape = decodeDslDuration(ticks, d);
    if (shape) return shape;
  }
  return null;
}
var LEGAL_TICKS = (() => {
  const set = /* @__PURE__ */ new Set();
  for (const b of BASE_DURATIONS) {
    for (const d of [0, 1, 2]) set.add(withDots(b, d));
  }
  set.add(DURATION_TICKS.tripletThird);
  set.add(DURATION_TICKS.quintupletFifth);
  set.add(DURATION_TICKS.sextupletSixth);
  set.add(DURATION_TICKS.septupletSeventh);
  return [...set].sort((a, b) => a - b);
})();
var LEGAL_SET = new Set(LEGAL_TICKS);
function isLegalTick(t) {
  return LEGAL_SET.has(t);
}
function undotTicks(ticks, dot) {
  const factor = dot === 1 ? 1.5 : dot === 2 ? 1.75 : 1;
  return Math.round(ticks / factor);
}
function beamCount(ticks) {
  if (ticks <= 0 || ticks >= TICKS_PER_BEAT) return 0;
  const ratio = TICKS_PER_BEAT / ticks;
  if (!Number.isInteger(ratio)) return 0;
  const n = Math.log2(ratio);
  return Number.isInteger(n) ? n : 0;
}
function tupletBeamCount(totalTicks, n) {
  if (!Number.isFinite(totalTicks) || !Number.isFinite(n) || n <= 1 || totalTicks <= 0) return 0;
  const replaced = 2 ** Math.floor(Math.log2(Math.min(n, MAX_TUPLET_NOTES)));
  if (!Number.isFinite(replaced) || replaced < 1) return 0;
  const nominal = totalTicks / replaced;
  for (let beams = 0; beams <= 6; beams += 1) {
    const unit = TICKS_PER_BEAT / 2 ** beams;
    for (const factor of [1, 1.5, 1.75]) {
      if (Math.abs(unit * factor - nominal) < 0.5) {
        return unit * factor >= TICKS_PER_BEAT ? 0 : beams;
      }
    }
  }
  return beamCount(Math.floor(nominal));
}

// src/v2/parts.ts
var DEFAULT_PART = { id: "1", name: "\u58F0\u90E8 1", gain: 1 };
function scoreParts(score2) {
  return [{ ...score2.part ?? DEFAULT_PART, events: score2.events, groups: score2.groups }, ...score2.parts ?? []];
}
function partScore(score2, id) {
  const part = scoreParts(score2).find((p) => p.id === id) ?? scoreParts(score2)[0];
  const { events, groups, ...info } = part;
  const { parts: _parts, part: _part, ...base } = score2;
  return { ...base, events, groups, ...score2.part ? { part: info } : {} };
}
function assembleParts(score2, parts) {
  const [first, ...rest] = parts;
  const { events, groups, ...part } = first;
  const assembled = { ...score2, format: 3, events, groups, part, parts: rest };
  return { ...assembled, parts: rest.map((p) => {
    const aligned = withConductor(assembled, p.id);
    return { ...p, events: aligned.events };
  }) };
}
function namespacePart(score2, info) {
  const ids = new Map(score2.events.map((e, i) => [e.id, `p${info.id}:e${i + 1}`]));
  const gids = new Map(score2.groups.map((g, i) => [g.id, `p${info.id}:g${i + 1}`]));
  return {
    ...info,
    events: score2.events.map((e) => ({
      ...e,
      id: ids.get(e.id),
      ..."groupId" in e && e.groupId ? { groupId: gids.get(e.groupId) } : {},
      ...e.kind === "note" && e.ties ? { ties: e.ties.map((t) => ({ ...t, to: ids.get(t.to) })) } : {},
      ...e.kind === "note" && e.hairpinTo ? { hairpinTo: ids.get(e.hairpinTo) } : {}
    })),
    groups: score2.groups.map((g) => ({ ...g, id: gids.get(g.id), memberIds: g.memberIds.map((id) => ids.get(id)) }))
  };
}
function partMeasures(events) {
  const out = [];
  let from = 0;
  let ticks = 0;
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.kind === "note" || e.kind === "rest") ticks += e.ticks;
    if (e.kind === "barline" && ticks > 0) {
      out.push({ from, to: i + 1, ticks });
      from = i + 1;
      ticks = 0;
    }
  }
  if (ticks > 0) out.push({ from, to: events.length, ticks });
  return out;
}
function ensembleIssues(score2) {
  if (!score2.parts?.length) return [];
  const parts = scoreParts(score2);
  const measures2 = parts.map((p) => partMeasures(p.events));
  const out = [];
  parts.slice(1).forEach((p, pi) => {
    const current = measures2[pi + 1];
    if (current.length > measures2[0].length) {
      out.push(
        `\u300C${p.name}\u300D\u6BD4\u300C${parts[0].name}\u300D\u591A\u5199\u4E86 ${current.length - measures2[0].length} \u5C0F\u8282\uFF08${current.length} \u5C0F\u8282\u5BF9 ${measures2[0].length} \u5C0F\u8282\uFF09\u3002\u591A\u58F0\u90E8\u8C31\u91CC\uFF0C\u5176\u4ED6\u58F0\u90E8\u4E0D\u80FD\u6BD4\u7B2C\u4E00\u58F0\u90E8\u957F\uFF1A\u8981\u4E48\u662F\u8FD9\u4E00\u58F0\u90E8\u591A\u5199\u4E86\u5185\u5BB9\uFF0C\u8981\u4E48\u662F\u4E24\u4E2A\u58F0\u90E8\u7684\u5C0F\u8282\u7EBF\u6CA1\u5BF9\u9F50\u3002\u8BF7\u5BF9\u7167\u7B2C\u4E00\u58F0\u90E8\uFF0C\u4ECE\u7B2C ${measures2[0].length + 1} \u5C0F\u8282\u5F00\u59CB\u68C0\u67E5\u3002`
      );
    }
    current.forEach((m, i) => {
      if (measures2[0][i] && m.ticks !== measures2[0][i].ticks) {
        out.push(
          `\u300C${p.name}\u300D\u7684\u7B2C ${i + 1} \u5C0F\u8282\u662F ${m.ticks / TICKS_PER_BEAT} \u62CD\uFF0C\u800C\u300C${parts[0].name}\u300D\u7684\u540C\u4E00\u5C0F\u8282\u662F ${measures2[0][i].ticks / TICKS_PER_BEAT} \u62CD\u2014\u2014\u4E24\u4E2A\u58F0\u90E8\u7684\u540C\u4E00\u5C0F\u8282\u5FC5\u987B\u4E00\u6837\u957F\u3002\u591A\u534A\u662F\u8FD9\u4E00\u5C0F\u8282\u591A\u5199\u6216\u6F0F\u5199\u4E86\u97F3\u7B26\uFF08\u4F11\u6B62\u7B26\u4E5F\u7B97\uFF09\uFF0C\u8BF7\u5BF9\u7167\u7B2C\u4E00\u58F0\u90E8\u7684\u7B2C ${i + 1} \u5C0F\u8282\u8865\u9F50\u3002`
        );
      }
    });
  });
  return out;
}
function withConductor(score2, id) {
  const target = partScore(score2, id);
  if (!score2.part || id === score2.part.id) return target;
  const sourceMeasures = partMeasures(score2.events);
  const targetMeasures = partMeasures(target.events);
  const sourceHead = score2.events.slice(0, score2.events.findIndex((e) => "ticks" in e));
  const targetHead = target.events.slice(0, target.events.findIndex((e) => "ticks" in e));
  const keptBars = new Set(targetMeasures.map((m) => target.events[m.to - 1]?.id));
  const headBar = targetHead.find((e) => e.kind === "barline");
  if (headBar) keptBars.add(headBar.id);
  const clean = target.events.filter((e) => e.kind !== "jump" && (e.kind !== "barline" || keptBars.has(e.id))).map((e) => {
    if (e.kind !== "barline") return e;
    const {
      repeat: _r,
      times: _t,
      volta: _v,
      voltaOpen: _o,
      beatAfter: _b,
      breakAfter: _br,
      bpmAfter: _bm,
      dashed: _d,
      free: _f,
      ...bar
    } = e;
    return bar;
  });
  const sourceStarts = [0, ...sourceMeasures.map((m) => m.to)];
  const targetStarts = [0, ...targetMeasures.map((m) => m.to)];
  const srcBarOf = (boundary) => boundary === 0 ? sourceHead.find((e) => e.kind === "barline") : score2.events[sourceStarts[boundary] - 1];
  for (let boundary = sourceStarts.length - 1; boundary >= 0; boundary--) {
    const at = sourceStarts[boundary];
    let src = boundary === 0 ? sourceHead.find((e) => e.kind === "barline") : score2.events[at - 1];
    const dstOriginal = boundary === 0 ? targetHead.find((e) => e.kind === "barline") : target.events[(targetStarts[boundary] ?? 0) - 1];
    let index = dstOriginal ? clean.findIndex((e) => e.id === dstOriginal.id) : -1;
    if (src?.kind === "barline") {
      let dropVolta = false;
      if (src.volta !== void 0 || src.voltaOpen !== void 0) {
        for (let j = boundary + 1; j < sourceStarts.length; j++) {
          const b = srcBarOf(j);
          if (b?.volta || b?.repeat === "end" || b?.repeat === "both") {
            dropVolta = j >= targetStarts.length;
            break;
          }
        }
        if (dropVolta) {
          const { volta: _v, voltaOpen: _o, ...rest } = src;
          src = rest;
        }
      }
      const attributes = {
        style: src.style ?? "single",
        dashed: src.dashed,
        free: src.free,
        repeat: src.repeat,
        times: src.times,
        volta: src.volta,
        voltaOpen: src.voltaOpen,
        partial: src.partial,
        beatAfter: src.beatAfter,
        breakAfter: src.breakAfter,
        bpmAfter: src.bpmAfter
      };
      if (clean[index]?.kind === "barline") clean[index] = { ...clean[index], ...attributes };
      else if (boundary === 0) {
        clean.unshift({ id: `p${id}:conductor:start`, kind: "barline", ...attributes });
        index = 0;
      }
    }
    const jumps = [];
    const tailJumps = [];
    const following = boundary === 0 ? sourceHead : [];
    if (boundary > 0) {
      for (let j = at; j < score2.events.length && !("ticks" in score2.events[j]); j++) following.push(score2.events[j]);
      for (let j = at - 2; j >= 0 && score2.events[j].kind === "jump"; j--) tailJumps.unshift({ ...score2.events[j] });
    }
    for (const e of following) {
      if (e.kind === "jump" || e.kind === "barline" && e.id !== src?.id) jumps.push({ ...e, id: `p${id}:conductor:${e.id}` });
    }
    if (jumps.length && index >= 0) clean.splice(index + 1, 0, ...jumps);
    if (tailJumps.length && index >= 0) {
      clean.splice(index, 0, ...tailJumps.map((e) => ({ ...e, id: `p${id}:conductor:${e.id}` })));
    }
  }
  return { ...target, events: clean };
}

// src/v2/meter.ts
var SEG_RE = /^([1-9]\d*)\/(1|2|4|8|16|32)$/;
function parseMeter(value) {
  if (!value) return null;
  const segs = [];
  for (const part of value.split(/[|+]/)) {
    const m = SEG_RE.exec(part.trim());
    if (!m || Number(m[1]) > 32) return null;
    segs.push({ num: Number(m[1]), den: Number(m[2]) });
  }
  return segs.length ? segs : null;
}
function validMeter(value) {
  return parseMeter(value) !== null;
}
function meterBeatOptions(beat) {
  const segs = parseMeter(beat);
  if (!segs) {
    const [n, d] = beat.split("/").map(Number);
    if (!Number.isFinite(n) || !Number.isFinite(d) || d <= 0) return [4];
    return [n * (4 / d)];
  }
  return segs.map((s) => s.num * (4 / s.den));
}
function beatsPerMeasure(beat) {
  return meterBeatOptions(beat)[0] ?? 4;
}
function meterAt(score2, index) {
  let beat = score2.meta.beat;
  for (let i = 0; i < index; i++) {
    const e = score2.events[i];
    if (e.kind === "barline" && e.beatAfter) beat = e.beatAfter;
  }
  return beat;
}
function groupTicks(beat) {
  if (beat === "3/8") return Math.round(TICKS_PER_BEAT * 1.5);
  const m = /^(\d+)\/(2|4|8|16)$/.exec(beat);
  if (m && [6, 9, 12].includes(Number(m[1]))) {
    const base = { 2: 2, 4: 1, 8: 0.5, 16: 0.25 }[Number(m[2])];
    return Math.round(TICKS_PER_BEAT * base * 3);
  }
  const segs = parseMeter(beat);
  if (segs && segs.length > 1 && segs.every((s) => s.den === 8 && [6, 9, 12].includes(s.num))) {
    return Math.round(TICKS_PER_BEAT * 1.5);
  }
  return TICKS_PER_BEAT;
}

// src/v2/pitch.ts
var LETTERS = "CDEFGAB";
var NATURAL = [0, 2, 4, 5, 7, 9, 11];
var MAJOR = [0, 2, 4, 5, 7, 9, 11];
var STAFF_INSTRUMENTS = [
  { id: "concert", label: "C \u8C03\uFF08\u65E0\u79FB\u8C03\uFF09", diatonic: 0, chromatic: 0 },
  { id: "clarinet-bb", label: "B\u266D \u5355\u7C27\u7BA1", diatonic: -1, chromatic: -2 },
  { id: "tenor-sax-bb", label: "B\u266D \u6B21\u4E2D\u97F3\u8428\u514B\u65AF", diatonic: -8, chromatic: -14 },
  { id: "alto-sax-eb", label: "E\u266D \u4E2D\u97F3\u8428\u514B\u65AF", diatonic: -5, chromatic: -9 }
];
function isStaffInstrument(value) {
  return STAFF_INSTRUMENTS.some((p) => p.id === value);
}
function instrumentOf(id) {
  return STAFF_INSTRUMENTS.find((p) => p.id === id) ?? STAFF_INSTRUMENTS[0];
}
function accidentalOffset(acc) {
  return acc === "#" ? 1 : acc === "x" ? 2 : acc === "b" ? -1 : acc === "bb" ? -2 : 0;
}
var TONIC_CACHE = /* @__PURE__ */ new Map();
var OFFSET_CACHE = /* @__PURE__ */ new Map();
function keyOffset(key) {
  const cached = OFFSET_CACHE.get(key);
  if (cached !== void 0) return cached;
  const body = /1\s*=\s*(.+)$/.exec(key)?.[1] ?? key;
  const m = /^\s*([#b♯♭]?)\s*([A-Ga-g])\s*([#b♯♭]?)/.exec(body);
  if (!m) {
    OFFSET_CACHE.set(key, 0);
    return 0;
  }
  const base = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
  const acc = (c) => c === "#" || c === "\u266F" ? 1 : c === "b" || c === "\u266D" ? -1 : 0;
  const off = (base[m[2].toLowerCase()] ?? 0) + acc(m[1]) + acc(m[3]);
  const out = off > 6 ? off - 12 : off;
  OFFSET_CACHE.set(key, out);
  return out;
}
function toMidi(degree, octave, key, accidental) {
  return 60 + MAJOR[degree - 1] + keyOffset(key) + octave * 12 + accidentalOffset(accidental);
}
function pitchMidi(p) {
  return 12 * (p.octave + 1) + NATURAL[p.step] + p.alter;
}
function keyTonic(key) {
  const cached = TONIC_CACHE.get(key);
  if (cached) return cached;
  const body = key.replace(/^\s*1\s*=\s*/, "");
  const m = /^\s*([#b♯♭]{0,2})([A-Ga-g])([#b♯♭]{0,2})\s*$/.exec(body);
  if (!m) {
    const fallback = { step: 0, alter: 0, octave: 4 };
    TONIC_CACHE.set(key, fallback);
    return fallback;
  }
  const mark = m[1] || m[3];
  const out = {
    step: LETTERS.indexOf(m[2].toUpperCase()),
    alter: /[#♯]/.test(mark) ? mark.length : /[b♭]/.test(mark) ? -mark.length : 0,
    octave: 4
  };
  TONIC_CACHE.set(key, out);
  return out;
}
function legacyPitch(degree, octave, key, accidental) {
  const step = (keyTonic(key).step + degree - 1) % 7;
  const midi = toMidi(degree, octave, key, accidental);
  const oct = Math.round((midi - 12 - NATURAL[step]) / 12);
  return { step, octave: oct, alter: midi - (12 * (oct + 1) + NATURAL[step]) };
}
function transposePitch(p, diatonic, chromatic) {
  const absolute = p.octave * 7 + p.step + diatonic;
  const octave = Math.floor(absolute / 7);
  const step = (absolute % 7 + 7) % 7;
  return { step, octave, alter: pitchMidi(p) + chromatic - (12 * (octave + 1) + NATURAL[step]) };
}
function writtenPitch(p, mode, instrument) {
  const t = instrumentOf(instrument);
  return mode === "concert" ? p : transposePitch(p, -t.diatonic, -t.chromatic);
}
function writtenKey(key, mode, instrument) {
  const p = writtenPitch(keyTonic(key), mode, instrument);
  return `1=${(p.alter > 0 ? "#" : "b").repeat(Math.abs(p.alter))}${LETTERS[p.step]}`;
}
function keyAlter(key, step) {
  const t = keyTonic(key);
  const degree = (step - t.step + 7) % 7;
  const diatonic = t.step + degree;
  const natural = NATURAL[step] + (diatonic >= 7 ? 12 : 0);
  return NATURAL[t.step] + t.alter + MAJOR[degree] - natural;
}
function accidentalGlyph(alter) {
  if (alter === 0) return "\u266E";
  if (alter === 2) return "\u{1D12A}";
  if (alter === -2) return "\u{1D12B}";
  return (alter > 0 ? "\u266F" : "\u266D").repeat(Math.abs(alter));
}

// src/v2/timeline.ts
var GRACE_TICKS = TICKS_PER_BEAT / 4;
function normalizeKey(key) {
  const m = /^\s*1\s*=\s*([#b♯♭]?)\s*([A-Ga-g])\s*([#b♯♭]?)\s*$/.exec(key);
  if (!m) return null;
  const char = m[1] || m[3];
  const acc = char === "#" || char === "\u266F" ? "#" : char === "b" || char === "\u266D" ? "b" : "";
  return `1=${acc}${m[2].toUpperCase()}`;
}

// src/v2/types.ts
var MEASURE_NUMBER_MODES = ["all", "line-ends", "none"];
function measureNumberMode(meta) {
  if (meta.measureNumbers && MEASURE_NUMBER_MODES.includes(meta.measureNumbers)) return meta.measureNumbers;
  return meta.showMeasureNumbers === false ? "none" : "all";
}
function parseMeasureNumberMode(v) {
  const s = v.trim().toLowerCase();
  if (/^(off|0|false|no|none|hide)$/.test(s)) return "none";
  if (/^(on|1|true|yes|all|full)$/.test(s)) return "all";
  if (/^(line-ends|lineends|ends|start-end|first-last)$/.test(s)) return "line-ends";
  return null;
}
var DEFAULT_FONT_SIZE = 24;
var DEFAULT_LETTER_SPACING = -10;
function isTimed(e) {
  return e.kind === "note" || e.kind === "rest";
}

// src/v2/edit.ts
function maxSeq(ids, prefix) {
  let m = 0;
  for (const id of ids) {
    const local = id.split(":").pop();
    const n = Number(local.startsWith(prefix) ? local.slice(prefix.length) : NaN);
    if (Number.isFinite(n) && n > m) m = n;
  }
  return m;
}
function autoGroupBeats(score2) {
  const noteIds = new Set(score2.events.filter((e) => e.kind === "note").map((e) => e.id));
  if (score2.events.some((e) => e.kind === "note" && e.hairpinTo && !noteIds.has(e.hairpinTo))) {
    score2 = { ...score2, events: score2.events.map((e) => {
      if (e.kind !== "note" || !e.hairpinTo || noteIds.has(e.hairpinTo)) return e;
      const { hairpinTo: _to, hairpin: _kind, ...rest } = e;
      return rest;
    }) };
  }
  if (score2.format === 3 && score2.groups.some((g) => g.auto)) {
    const keep = score2.groups.filter((g) => !g.auto);
    const keptIds = new Set(keep.map((g) => g.id));
    score2 = { ...score2, groups: keep, events: score2.events.map((e) => {
      if ("groupId" in e && e.groupId && !keptIds.has(e.groupId)) {
        const { groupId: _g, ...rest } = e;
        return rest;
      }
      return e;
    }) };
  }
  let beatTicks = score2.format === 3 ? groupTicks(score2.meta.beat) : TICKS_PER_BEAT;
  const grouped = /* @__PURE__ */ new Set();
  for (const g of score2.groups) for (const id of g.memberIds) grouped.add(id);
  const existing = new Set(score2.groups.map((g) => g.memberIds.join(",")));
  const added = [];
  let seq = maxSeq(score2.groups.map((g) => g.id), "g");
  let tick = 0;
  let run = [];
  let sum = 0;
  let target = 0;
  const flush = () => {
    const shortOnly = run.every((id) => {
      const e = score2.events.find((event) => event.id === id);
      return e && isTimed(e) && undotTicks(e.ticks, e.dot ?? 0) < TICKS_PER_BEAT;
    });
    if (run.length >= 2 && sum === target && shortOnly && !existing.has(run.join(","))) {
      seq += 1;
      added.push({ id: `${score2.part ? `p${score2.part.id}:` : ""}g${seq}`, totalTicks: target, memberIds: [...run], ...score2.format === 3 ? { auto: true } : {} });
    }
    run = [];
    sum = 0;
    target = 0;
  };
  for (const ev of score2.events) {
    if (ev.kind === "barline") {
      flush();
      if (score2.format === 3) tick = 0;
      if (score2.format === 3 && ev.beatAfter) beatTicks = groupTicks(ev.beatAfter);
      continue;
    }
    if (ev.kind !== "note" && ev.kind !== "rest") continue;
    if (grouped.has(ev.id)) {
      flush();
      tick += ev.ticks;
      continue;
    }
    if (run.length === 0) {
      run = [ev.id];
      sum = ev.ticks;
      target = beatTicks - tick % beatTicks;
    } else {
      run.push(ev.id);
      sum += ev.ticks;
    }
    tick += ev.ticks;
    if (run.length > 0 && sum >= target) flush();
  }
  flush();
  if (added.length === 0) return score2;
  const gidOf = /* @__PURE__ */ new Map();
  for (const g of added) for (const id of g.memberIds) gidOf.set(id, g.id);
  return {
    ...score2,
    groups: [...score2.groups, ...added],
    events: score2.events.map(
      (e) => gidOf.has(e.id) ? { ...e, groupId: gidOf.get(e.id) } : e
    )
  };
}
function healDurations(score2) {
  let healed = false;
  const events = score2.events.map((e) => {
    if (e.kind !== "note" && e.kind !== "rest") return e;
    const t = e;
    if (decodeDslDuration(t.ticks, t.dot ?? 0)) return e;
    const shape = normalizeDslDuration(t.ticks, t.dot ?? 0);
    if (!shape) return e;
    healed = true;
    return { ...t, dot: shape.dot };
  });
  return healed ? { ...score2, events } : score2;
}

// src/v2/lyrics.ts
function lyricTrackNames(score2) {
  const count = Math.max(score2.part?.lyricNames?.length ?? 0, 0, ...score2.events.map((e) => e.kind === "note" ? Math.max(e.lyrics?.length ?? 0, e.lyricLinks?.length ?? 0) : 0));
  return Array.from({ length: count }, (_, i) => score2.part?.lyricNames?.[i] ?? `\u7B2C ${i + 1} \u6BB5\u6B4C\u8BCD`);
}
function lyricTokens(text2) {
  const tokens = text2.match(/"(?:[^"\\]|\\.)*"(?=\s|$)|[^\s]+/g) ?? [];
  return tokens.filter((t) => t !== "|").map((t) => t === "_" ? "" : t.startsWith('"') ? JSON.parse(t) : t);
}
function lyricRows(score2) {
  const notes = score2.events.filter((e) => e.kind === "note");
  const count = lyricTrackNames(score2).length;
  return Array.from({ length: count }, (_, i) => {
    const words = notes.map((n) => n.lyrics?.[i] ?? "");
    while (words.length && !words[words.length - 1]) words.pop();
    return words.map((w) => !w ? "_" : /\s|["\\]/.test(w) || w === "_" || w === "|" ? JSON.stringify(w) : w).join(" ");
  });
}
function applyLyrics(score2, rows) {
  const count = score2.events.filter((e) => e.kind === "note").length;
  const errors = [];
  if (rows.length > 6) errors.push("\u6700\u591A\u652F\u6301\u516D\u6BB5\u6B4C\u8BCD");
  const verses = rows.map((row, i) => {
    try {
      const words = lyricTokens(row);
      if (words.length > count) errors.push(`\u7B2C ${i + 1} \u6BB5\u6709 ${words.length} \u4E2A\u6B4C\u8BCD\u4F4D\u7F6E\uFF0C\u5F53\u524D\u58F0\u90E8\u53EA\u6709 ${count} \u4E2A\u97F3\u7B26`);
      return words;
    } catch {
      errors.push(`\u7B2C ${i + 1} \u6BB5\u6B4C\u8BCD\u7684\u53CC\u5F15\u53F7\u6216\u8F6C\u4E49\u4E0D\u6B63\u786E`);
      return [];
    }
  });
  if (errors.length) return { score: score2, errors };
  let index = 0;
  return { errors, score: { ...score2, format: 3, events: score2.events.map((e) => {
    if (e.kind !== "note") return e;
    const lyrics = verses.map((v) => v[index] ?? "");
    index++;
    while (lyrics.length && !lyrics[lyrics.length - 1]) lyrics.pop();
    const { lyrics: _lyrics, ...base } = e;
    return lyrics.length ? { ...base, lyrics } : base;
  }) } };
}
function lyricLinkRows(score2) {
  const notes = score2.events.filter((e) => e.kind === "note");
  return Array.from({ length: lyricTrackNames(score2).length }, (_, verse) => notes.flatMap((n, i) => {
    const link = n.lyricLinks?.[verse];
    return link ? [`${i + 1}${link === "extend" ? "~" : "-"}`] : [];
  }).join(" "));
}
function applyLyricLinks(score2, rows) {
  const notes = score2.events.filter((e) => e.kind === "note");
  const links = /* @__PURE__ */ new Map();
  const errors = [];
  rows.forEach((row, verse) => {
    const used = /* @__PURE__ */ new Set();
    for (const token of row.trim().split(/\s+/).filter(Boolean)) {
      const match = /^([1-9]\d*)([~-])$/.exec(token);
      const index = match ? Number(match[1]) - 1 : -1;
      if (!match || !notes[index] || used.has(index)) {
        errors.push(`\u6B4C\u8BCD\u7EBF ${verse + 1} \u7684\u4F4D\u7F6E\u65E0\u6548\u6216\u91CD\u590D\uFF1A${token}`);
        continue;
      }
      used.add(index);
      const value = links.get(notes[index].id) ?? [];
      while (value.length <= verse) value.push(null);
      value[verse] = match[2] === "~" ? "extend" : "hyphen";
      links.set(notes[index].id, value);
    }
  });
  if (errors.length) return { score: score2, errors };
  return { errors, score: { ...score2, format: 3, events: score2.events.map((e) => {
    if (e.kind !== "note") return e;
    const { lyricLinks: _old, ...base } = e;
    const lyricLinks = links.get(e.id);
    return lyricLinks ? { ...base, lyricLinks } : base;
  }) } };
}

// src/v2/dsl.ts
var NOTE_RE = /^([v^#b♯♭♮]*)([0-7Xx])([v^]*)(\.{0,2})(?:\/([1-8]))?(-*)(~?)([!=>@HtkVfdmwsxqhrguazR]*)('([0-5]))?(\[[^[\]]{1,4}\])?$/;
var TECHNIQUE_LETTER = {
  V: "breath",
  // 换气 V（大写，避开低八度点 v）
  r: "trill",
  // 颤音 tr（画 tr + 波浪延展线，GB/T 46845—2025 §7.5.3 形态）
  f: "flutter",
  // 花舌 *
  d: "da",
  // 打音 扌
  m: "mordentUp",
  // 上波音 ≈
  w: "mordentDown",
  // 下波音 ≈（上下翻转）
  s: "slideUp",
  // 上滑音 ↑
  x: "slideDown",
  // 下滑音 ↓
  q: "bendUp",
  // 上弯音（向上折线箭头）
  h: "bendDown",
  // 下弯音（向下折线箭头）
  H: "slideH",
  // h 滑音（谱面画小写字母 h；小写 h 已被下弯音占用）
  u: "turn"
  // 回音（横置 ∞ 形，GB/T 46845—2025 §7.5.5）
};
var TECHNIQUE_OF = Object.fromEntries(
  Object.entries(TECHNIQUE_LETTER).map(([letter, value]) => [value, letter])
);
function accidentalOf(pre) {
  const hashes = (pre.match(/[#♯]/g) ?? []).length;
  const flats = (pre.match(/[b♭]/g) ?? []).length;
  if (hashes >= 2) return "x";
  if (flats >= 2) return "bb";
  if (hashes) return "#";
  if (flats) return "b";
  if (pre.includes("\u266E")) return "\u266E";
  return void 0;
}
function accidentalDsl(acc) {
  return acc === "x" ? "##" : acc === "bb" ? "bb" : acc;
}
var DYNAMIC_RE = /^(pp|mp|mf|ff|p|f|cresc|dim)$/;
var DEFAULT_META = {
  title: "\u672A\u547D\u540D\u66F2\u8C31",
  key: "1=C",
  beat: "4/4",
  bpm: 90,
  // 没指定音色时一律**钢琴**（用户 0.2.186 定）：装上真采样音色后，
  // 默认值要是某件乐器的话，老谱一播就变成那件乐器，不可预期
  patch: 0
};
var FATAL_ERROR_RE = /不支持的 JPS 语法版本|多声部文件需要在谱头写|多声部文件的音符必须写在|谱面为空|声明应为|编号 \d+ 重复|锚定范围不合法|锚定音符不存在|歌词/;
var DiagCollector = class extends Array {
  constructor() {
    super(...arguments);
    this.issues = [];
    this.ctx = {};
  }
  push(...items) {
    for (const item of items) {
      this.issues.push({
        ...this.ctx,
        message: item,
        ...FATAL_ERROR_RE.test(item) ? { fatal: true } : {}
      });
    }
    return super.push(...items);
  }
};
function isFatalIssue(issue) {
  return issue.fatal === true || FATAL_ERROR_RE.test(issue.message);
}
function fatalErrors(result) {
  return (result.issues ?? result.errors.map((message) => ({ message }))).some(isFatalIssue);
}
function parseGraceNotes(text2) {
  if (!text2) return null;
  const parts = text2.match(/[#b♯♭♮]*[1-7][v^]*/g);
  if (!parts || parts.join("") !== text2) return null;
  return parts.map((p) => {
    const m = /^([#b♯♭♮]*)([1-7])([v^]*)$/.exec(p);
    let octave = 0;
    for (const c of m[3]) octave += c === "^" ? 1 : -1;
    const g = { degree: Number(m[2]), octave };
    const acc = accidentalOf(m[1]);
    if (acc) g.accidental = acc;
    return g;
  });
}
function renderGraceNote(g) {
  const oct = g.octave > 0 ? "^".repeat(g.octave) : "v".repeat(-g.octave);
  return `${g.accidental ? accidentalDsl(g.accidental) : ""}${g.degree}${oct}`;
}
function parseUnisonTargets(text2) {
  const t = text2.trim();
  if (!t) return null;
  const out = [];
  for (const seg of t.split(/[,，]/)) {
    const m = /^(\d+)(?:\s*[-—~至]\s*(\d+))?$/.exec(seg.trim());
    if (!m) return null;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (a < 1 || b < 1 || a > 32 || b > 32) return null;
    for (let n = Math.min(a, b); n <= Math.max(a, b); n += 1) out.push(n);
  }
  return [...new Set(out)].sort((x, y) => x - y);
}
function parseDsl(text2) {
  const cueBlocks = [];
  const cueErrors = [];
  let curCue = null;
  const kept = [];
  for (const raw of text2.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^@(?:小谱|cue)(?=\s|$)/i.test(line)) {
      const m = /^@(?:小谱|cue)\s+(\d+)(?:\s*[-—~至]\s*(\d+))?(?:\s*\/\s*(\d+))?(?:\s+("(?:[^"\\]|\\.)*"))?\s*$/i.exec(line);
      if (!m) {
        cueErrors.push('\u5C0F\u5B57\u8C31\u58F0\u660E\u5E94\u4E3A @\u5C0F\u8C31 2-3 "\u540D\u79F0"\uFF08\u951A\u5C0F\u8282\u8D77\u6B62\uFF09\u6216 @\u5C0F\u8C31 3/2 "\u540D\u79F0"\uFF08\u951A\u7B2C 3 \u5C0F\u8282\u7B2C 2 \u4E2A\u97F3\u7B26\uFF09');
        curCue = null;
        continue;
      }
      const anchor = m[3] !== void 0 ? { start: Number(m[1]), end: Number(m[1]), nth: Number(m[3]) } : { start: Number(m[1]), end: m[2] ? Number(m[2]) : Number(m[1]), nth: void 0 };
      curCue = {
        ...anchor.nth !== void 0 ? { nth: anchor.nth } : {},
        anchorStart: anchor.start,
        anchorEnd: anchor.end,
        name: m[4] ? JSON.parse(m[4]) : void 0,
        lines: []
      };
      if (curCue.anchorEnd < curCue.anchorStart) cueErrors.push(`\u5C0F\u5B57\u8C31\u951A\u5B9A\u8303\u56F4\u4E0D\u5408\u6CD5\uFF08\u6B62\u5C0F\u8282\u4E0D\u80FD\u5C0F\u4E8E\u8D77\u5C0F\u8282\uFF09\uFF1A${line}`);
      cueBlocks.push(curCue);
      continue;
    }
    if (curCue) {
      if (line.startsWith("@") || line === "---") curCue = null;
      else {
        curCue.lines.push(raw);
        continue;
      }
    }
    kept.push(raw);
  }
  text2 = kept.join("\n");
  const version = /^@format\s+(\S+)\s*$/mi.exec(text2)?.[1];
  if (version && version !== "3") return { score: null, errors: [`\u4E0D\u652F\u6301\u7684 JPS \u8BED\u6CD5\u7248\u672C\uFF1A${version}`] };
  const modern = version === "3";
  if (!modern && /^@part\b/mi.test(text2)) return { score: null, errors: ["\u591A\u58F0\u90E8\u6587\u4EF6\u9700\u8981\u5728\u8C31\u5934\u5199 @format 3"] };
  if (!modern) return parseSingle(text2);
  const header = [];
  const blocks = [];
  const errors = new DiagCollector();
  const headerLines = text2.split(/\r?\n/);
  for (let srcIdx = 0; srcIdx < headerLines.length; srcIdx++) {
    const raw = headerLines[srcIdx];
    errors.ctx = { line: srcIdx + 1 };
    const line = raw.trim();
    if (/^@part\b/i.test(line)) {
      const match = /^@part\s+([1-9]\d*)\s+("(?:[^"\\]|\\.)*")\s*$/i.exec(line);
      if (!match) {
        errors.push('\u58F0\u90E8\u58F0\u660E\u5E94\u4E3A @part 1 "\u4E3B\u65CB\u5F8B"');
        continue;
      }
      if (blocks.some((b) => b.id === match[1])) {
        errors.push(`\u58F0\u90E8\u7F16\u53F7 ${match[1]} \u91CD\u590D`);
        continue;
      }
      try {
        blocks.push({ id: match[1], name: JSON.parse(match[2]), gain: 1, lines: [] });
      } catch {
        errors.push(`\u58F0\u90E8 ${match[1]} \u7684\u540D\u79F0\u5F15\u53F7\u6216\u8F6C\u4E49\u4E0D\u6B63\u786E`);
      }
    } else if (/^@mix\b/i.test(line)) {
      const m = /^@mix\s+(0(?:\.\d+)?|1(?:\.0+)?)\s+(on|off)\s+(solo|all)\s*$/i.exec(line);
      const block = blocks[blocks.length - 1];
      if (!block || !m) errors.push("\u58F0\u90E8\u8BD5\u542C\u8BBE\u7F6E\u5E94\u4E3A @mix 0.8 on all\uFF0C\u5E76\u653E\u5728\u58F0\u90E8\u58F0\u660E\u4E4B\u540E");
      else {
        block.gain = Number(m[1]);
        block.muted = m[2].toLowerCase() === "off";
        block.solo = m[3].toLowerCase() === "solo";
      }
    } else if (/^@staff\b/i.test(line)) {
      const block = blocks[blocks.length - 1];
      const m = /^@staff\s+(\S+)\s+(auto|treble|bass)\s*$/i.exec(line);
      if (!block || !m || !isStaffInstrument(m[1])) errors.push("\u4E94\u7EBF\u8C31\u8BBE\u7F6E\u5E94\u4E3A @staff concert auto\uFF08\u6216 treble\uFF0Fbass\uFF09\uFF0C\u653E\u5728\u58F0\u90E8\u58F0\u660E\u4E4B\u540E");
      else {
        block.staffInstrument = m[1];
        block.staffClef = m[2].toLowerCase();
      }
    } else if (/^@lyricnames\b/i.test(line)) {
      const block = blocks[blocks.length - 1];
      try {
        const names = JSON.parse(line.replace(/^@lyricnames\s*/i, ""));
        if (!block || !Array.isArray(names) || names.length > 6 || names.some((n) => typeof n !== "string" || !n.trim())) throw new Error();
        block.lyricNames = names;
      } catch {
        errors.push('\u6B4C\u8BCD\u884C\u540D\u79F0\u5E94\u4E3A @lyricNames ["\u7B2C\u4E00\u6BB5", "\u7B2C\u4E8C\u6BB5"]\uFF0C\u653E\u5728\u5173\u8054\u58F0\u90E8\u58F0\u660E\u4E4B\u540E\uFF0C\u6700\u591A\u516D\u6761');
      }
    } else if (/^@lyriccolors\b/i.test(line)) {
      const block = blocks[blocks.length - 1];
      const isColor = (c) => typeof c === "string" && /^#[0-9a-fA-F]{3,8}$/.test(c);
      try {
        const colors = JSON.parse(line.replace(/^@lyriccolors\s*/i, ""));
        if (!block || !Array.isArray(colors) || colors.length > 6 || colors.some((c) => c !== null && !isColor(c))) throw new Error();
        block.lyricColors = colors;
      } catch {
        errors.push('\u6B4C\u8BCD\u884C\u989C\u8272\u5E94\u4E3A @lyricColors ["#e6194b", null]\uFF0C\u653E\u5728\u5173\u8054\u58F0\u90E8\u58F0\u660E\u4E4B\u540E\uFF0C\u6700\u591A\u516D\u6761');
      }
    } else if (/^@patch\b/i.test(line) && blocks.length) {
      const m = /^@patch\s+(\d+)\s*$/i.exec(line);
      const block = blocks[blocks.length - 1];
      if (!m || Number(m[1]) > 255) errors.push("\u58F0\u90E8\u97F3\u8272\u5E94\u4E3A @patch 66\uFF080-255 \u7684\u6574\u6570\uFF09\uFF0C\u653E\u5728\u58F0\u90E8\u58F0\u660E\u4E4B\u540E");
      else block.patch = Number(m[1]);
    } else if (/^@patchoct\b/i.test(line) && blocks.length) {
      const m = /^@patchoct\s+(-?\d+)\s*$/i.exec(line);
      const block = blocks[blocks.length - 1];
      if (!m || Number(m[1]) < -2 || Number(m[1]) > 2) errors.push("\u58F0\u90E8\u97F3\u8272\u516B\u5EA6\u5E94\u4E3A @patchOct 1\uFF08-2 \u5230 2 \u7684\u6574\u6570\uFF09\uFF0C\u653E\u5728\u58F0\u90E8\u58F0\u660E\u4E4B\u540E");
      else block.patchOctave = Number(m[1]);
    } else if (/^@hidden\b/i.test(line) && blocks.length) {
      const m = /^@hidden\s+(on|off)\s*$/i.exec(line);
      const block = blocks[blocks.length - 1];
      if (!m) errors.push("\u58F0\u90E8\u9690\u85CF\u5E94\u4E3A @hidden on\uFF08\u6216 off\uFF09\uFF0C\u653E\u5728\u58F0\u90E8\u58F0\u660E\u4E4B\u540E");
      else block.hidden = m[1].toLowerCase() === "on";
    } else if (line.startsWith("@")) header.push(raw);
    else if (blocks.length) blocks[blocks.length - 1].lines.push(raw);
    else if (line && !line.startsWith("//") && line !== "---") header.push(raw);
  }
  const withCues = (r2) => {
    const preIssues = r2.issues ?? r2.errors.map((message) => ({ message }));
    const finish = (cues2) => {
      const allErrors = [...r2.errors, ...cueErrors];
      const allIssues = [
        ...preIssues,
        ...cueErrors.map((message) => ({ message }))
      ];
      const blocked = allIssues.some(isFatalIssue);
      return {
        ...r2,
        errors: allErrors,
        issues: allIssues,
        score: blocked || !r2.score ? null : cues2 ? { ...r2.score, cues: cues2 } : r2.score
      };
    };
    if (preIssues.some(isFatalIssue) || !cueBlocks.length || !r2.score) return finish();
    const cues = cueBlocks.map((cb, i) => {
      const anchor = cb.nth !== void 0 ? `${cb.anchorStart}/${cb.nth}` : cb.anchorStart === cb.anchorEnd ? `${cb.anchorStart}` : `${cb.anchorStart}-${cb.anchorEnd}`;
      const body = cb.lines.join("\n");
      const parsed2 = modern ? (() => {
        const pr = parseSingle(normalizeModern(body), true);
        return pr.score ? { ...pr, score: autoGroupBeats(pr.score) } : pr;
      })() : parseDsl(body);
      const base = {
        id: `cue${i + 1}`,
        ...cb.name ? { name: cb.name } : {},
        ...cb.nth !== void 0 ? (() => {
          const anchorId = locateAnchorId(r2.score.events, cb.anchorStart, cb.nth);
          if (!anchorId) cueErrors.push(`\u5C0F\u5B57\u8C31\uFF08\u951A${anchor}\uFF09\uFF1A\u951A\u5B9A\u97F3\u7B26\u4E0D\u5B58\u5728\uFF08\u7B2C ${cb.anchorStart} \u5C0F\u8282\u6CA1\u6709\u7B2C ${cb.nth} \u4E2A\u97F3\uFF09`);
          return { anchorId: anchorId ?? "" };
        })() : { anchorStart: cb.anchorStart, anchorEnd: cb.anchorEnd },
        text: cb.lines.join("\n")
      };
      if (parsed2.errors.length) cueErrors.push(...parsed2.errors.map((e) => `\u5C0F\u5B57\u8C31\uFF08\u951A${anchor}\uFF09\uFF1A${e}`));
      if (!parsed2.score) return base;
      return { ...base, events: parsed2.score.events, groups: parsed2.score.groups };
    });
    return finish(cues);
  };
  if (fatalErrors({ score: null, errors })) return withCues({ score: null, errors, issues: errors.issues, lineEvents: {} });
  if (!blocks.length) {
    const result = parseSingle(normalizeModern(text2), true);
    return withCues({ ...result, score: result.score ? autoGroupBeats(result.score) : null });
  }
  if (header.some((l) => l.trim() && !l.trim().startsWith("@") && !l.trim().startsWith("//"))) {
    errors.push("\u591A\u58F0\u90E8\u6587\u4EF6\u7684\u97F3\u7B26\u5FC5\u987B\u5199\u5728 @part \u58F0\u90E8\u58F0\u660E\u4E4B\u540E");
    return withCues({ score: null, errors, issues: errors.issues, lineEvents: {} });
  }
  const parsed = blocks.map((b) => ({ block: b, result: parseSingle(normalizeModern([...header, ...b.lines].join("\n")), true) }));
  const mergedLineEvents = {};
  for (const { block, result } of parsed) {
    for (const [ln, ids] of Object.entries(result.lineEvents ?? {})) mergedLineEvents[`${block.name}#${ln}`] = ids;
    for (const issue of result.issues ?? result.errors.map((message) => ({ message }))) {
      errors.push(`${block.name}\uFF1A${issue.message}`);
      const added = errors.issues[errors.issues.length - 1];
      if (added) Object.assign(added, { ...issue, part: block.name, message: added.message });
    }
  }
  if (fatalErrors({ score: null, errors }) || parsed.some((p) => !p.result.score)) return withCues({ score: null, errors, issues: errors.issues, lineEvents: mergedLineEvents });
  return withCues({ score: assembleParts(parsed[0].result.score, parsed.map(({ block, result }) => {
    const { lines: _lines, ...info } = block;
    return namespacePart(autoGroupBeats(result.score), {
      ...info,
      muted: info.muted ?? false,
      solo: info.solo ?? false,
      hidden: info.hidden ?? false
    });
  })), errors, issues: errors.issues, lineEvents: mergedLineEvents });
}
function normalizeModern(text2) {
  return text2.split(/(^\s*@[^\n]*$|^\s*\/\/[^\n]*$|^\s*歌词(?:线)?[1-6]:[^\n]*$)/m).map((segment) => {
    if (segment.trim().startsWith("@") || segment.trim().startsWith("//") || /^歌词(?:线)?[1-6]:/.test(segment.trim())) return segment;
    return segment.replace(/(^|\s|[<(}])([#b♯♭♮]?[v^]*[0-7Xx][v^]*\.{0,2})(\/{1,3})(?![\d/])/g, (_, before, note, slashes) => `${before}${note}/${2 ** slashes.length}`).replace(/<(\d+):\s*([^<>]+)>/g, (full, numStr, body) => {
      const n = Number(numStr);
      const tokens = body.trim().split(/\s+/);
      if (n < 2 || tokens.length !== n || !tokens.every((t) => /^[#b♯♭♮]?[0-7][v^]*[!=>@tkVrfdmwsxqh]*$/.test(t))) return full;
      return `<${n}: ${tokens.map((t) => t.replace(/^([#b♯♭♮]?[0-7][v^]*)/, `$1/${n}`)).join(" ")}>`;
    });
  }).join("");
}
function parseSingle(text2, modern = false) {
  const errors = new DiagCollector();
  const meta = { ...DEFAULT_META };
  const body = [];
  const bodyLineNo = [];
  const lineEvents = {};
  const hasBody = text2.split(/\r?\n/).some((raw) => {
    const line = raw.trim();
    return !!line && line !== "---" && !line.startsWith("//") && !line.startsWith("@") && !/^歌词(线)?[1-6]:/.test(line);
  });
  const lyrics = [];
  const lyricNumbers = /* @__PURE__ */ new Set();
  const lyricLinks = [];
  const linkNumbers = /* @__PURE__ */ new Set();
  const srcLines = text2.split(/\r?\n/);
  for (let srcIdx = 0; srcIdx < srcLines.length; srcIdx++) {
    const raw = srcLines[srcIdx];
    errors.ctx = { line: srcIdx + 1 };
    const line = raw.trim();
    if (!line || line === "---") continue;
    if (line.startsWith("//")) continue;
    const link = /^歌词线([1-6]):\s*(.*)$/.exec(line);
    if (link) {
      if (!modern) errors.push("\u6B4C\u8BCD\u7EBF\u9700\u8981 @format 3");
      const verse = Number(link[1]) - 1;
      if (linkNumbers.has(verse)) errors.push(`\u6B4C\u8BCD\u7EBF ${verse + 1} \u91CD\u590D`);
      linkNumbers.add(verse);
      lyricLinks[verse] = link[2];
      continue;
    }
    const lyric = /^歌词([1-6]):\s*(.*)$/.exec(line);
    if (lyric) {
      if (!modern) errors.push("\u6B4C\u8BCD\u9700\u8981 @format 3");
      const verse = Number(lyric[1]) - 1;
      if (lyricNumbers.has(verse)) errors.push(`\u6B4C\u8BCD ${verse + 1} \u91CD\u590D`);
      lyricNumbers.add(verse);
      lyrics[verse] = lyric[2];
      continue;
    }
    if (line.startsWith("@")) {
      const sp = line.indexOf(" ");
      const k = (sp > 0 ? line.slice(1, sp) : line.slice(1)).toLowerCase();
      const v = sp > 0 ? line.slice(sp + 1).trim() : "";
      switch (k) {
        case "title":
          meta.title = v;
          break;
        case "key":
          meta.key = v;
          break;
        case "beat":
          meta.beat = v;
          break;
        case "bpm": {
          const n = Number(v);
          if (Number.isFinite(n) && n > 0) meta.bpm = n;
          else errors.push(`BPM \u89E3\u6790\u5931\u8D25\uFF1A${v}`);
          break;
        }
        case "patch": {
          const n = Number(v);
          if (Number.isInteger(n) && n >= 0 && n <= 255) meta.patch = n;
          else errors.push(`patch \u89E3\u6790\u5931\u8D25\uFF1A${v}`);
          break;
        }
        case "patchoct": {
          const n = Number(v);
          if (Number.isInteger(n) && n >= -2 && n <= 2) meta.patchOctave = n;
          break;
        }
        case "patchname":
          meta.patchName = v;
          break;
        case "sub":
          meta.sub = v;
          break;
        case "note":
          meta.notes = [...meta.notes ?? [], v].slice(0, 4);
          break;
        case "size": {
          const n = Number(v);
          if (Number.isFinite(n) && n >= 12 && n <= 56) meta.fontSize = n;
          else errors.push(`\u5B57\u53F7\u89E3\u6790\u5931\u8D25\uFF08\u5E94\u4E3A 12\u201356 \u7684\u6570\u5B57\uFF09\uFF1A${v}`);
          break;
        }
        case "space": {
          const n = Number(v);
          if (Number.isFinite(n) && n >= -20 && n <= 20) meta.letterSpacing = n;
          else errors.push(`\u5B57\u95F4\u8DDD\u89E3\u6790\u5931\u8D25\uFF08\u5E94\u4E3A -20\u201320 \u7684\u6570\u5B57\uFF09\uFF1A${v}`);
          break;
        }
        case "linegap": {
          const n = Number(v);
          if (Number.isFinite(n) && n >= -200 && n <= 48) meta.lineGap = n;
          else errors.push(`\u884C\u95F4\u8DDD\u89E3\u6790\u5931\u8D25\uFF08\u5E94\u4E3A -200\u201348 \u7684\u6570\u5B57\uFF09\uFF1A${v}`);
          break;
        }
        case "measureno": {
          const mode = parseMeasureNumberMode(v);
          if (!mode) {
            errors.push(`\u5C0F\u8282\u53F7\u6A21\u5F0F\u89E3\u6790\u5931\u8D25\uFF08\u5E94\u4E3A all / line-ends / off\uFF09\uFF1A${v}`);
            break;
          }
          meta.measureNumbers = mode;
          meta.showMeasureNumbers = mode !== "none";
          break;
        }
        default:
          break;
      }
      continue;
    }
    body.push(line);
    bodyLineNo.push(srcIdx + 1);
  }
  const events = [];
  const groups = [];
  const byId = /* @__PURE__ */ new Map();
  let seq = 0;
  let groupSeq = 0;
  const nextId = () => `e${++seq}`;
  let lastNoteId = null;
  let pendingTie = false;
  let pendingKey;
  let currentBeat = meta.beat;
  let hairpinStart = null;
  let octavaStart = null;
  const slurStack = [];
  let slurSeq = 0;
  let currentGroup = null;
  let spanTuplet = null;
  const topGroup = () => currentGroup;
  const addTie = (fromId, toId, kind, g) => {
    const from = byId.get(fromId);
    if (!from || from.kind !== "note") return;
    from.ties = [...from.ties ?? [], { to: toId, kind, ...g ? { g } : {} }];
  };
  const pushTimed = (core, gBefore, gAfter, hiddenRest = false) => {
    const m = NOTE_RE.exec(core);
    if (!m) {
      errors.push(`\u65E0\u6CD5\u89E3\u6790\u7684\u8BB0\u53F7\uFF1A${core}`);
      return;
    }
    const [, pre, digit, post, dots, div, dashes, tieMark, artic, , fngDigit, custom] = m;
    let octave = 0;
    for (const c of pre + post) {
      if (c === "^") octave += 1;
      else if (c === "v") octave -= 1;
    }
    const accidental = accidentalOf(pre);
    const divN = div ? Number(div) : 1;
    const base = DIVISION_TICKS[divN];
    if (base === void 0) {
      errors.push(`\u4E0D\u652F\u6301\u7684\u9664\u6CD5\u8BB0\u53F7 /${divN}`);
      return;
    }
    const dotCount = dots.length;
    let ticks = withDots(base, dotCount) + dashes.length * TICKS_PER_BEAT;
    const span = spanTuplet;
    if (span) {
      if (dots === "" && !div && dashes === "") ticks = tupletTickAt(span.spanTicks, span.n, span.used);
      else span.explicit = true;
      span.used += 1;
    }
    const isX = digit === "X" || digit === "x";
    const degree = isX ? 0 : Number(digit);
    const id = nextId();
    let ev;
    if (isX) {
      if (gBefore || gAfter) errors.push("\u501A\u97F3\u53EA\u80FD\u52A0\u5728\u97F3\u7B26\u4E0A\uFF0C\u4E0D\u80FD\u52A0\u5728 X \u7B26\u53F7\u4E0A");
      const xe = { id, kind: "rest", ticks, x: true };
      if (dotCount) xe.dot = dotCount;
      if (artic.includes("g")) xe.gray = true;
      ev = xe;
    } else if (degree === 0) {
      if (gBefore || gAfter) errors.push("\u501A\u97F3\u53EA\u80FD\u52A0\u5728\u97F3\u7B26\u4E0A\uFF0C\u4E0D\u80FD\u52A0\u5728\u4F11\u6B62\u7B26\u4E0A");
      const rest = { id, kind: "rest", ticks };
      if (dotCount) rest.dot = dotCount;
      if (artic.includes("g")) rest.gray = true;
      ev = rest;
      if (hiddenRest) rest.hidden = true;
    } else {
      const note = {
        id,
        kind: "note",
        degree,
        octave,
        ticks,
        dot: dotCount
      };
      if (accidental) note.accidental = accidental;
      if (pendingKey) {
        note.keyChange = pendingKey;
        pendingKey = void 0;
      }
      const arts = [];
      let fermata = false;
      let tongue;
      let gray = false;
      let tremolo = 0;
      let trillEnd = false;
      const techniques = [];
      for (const c of artic) {
        if (c === "!") arts.push("staccato");
        else if (c === "=") arts.push("tenuto");
        else if (c === ">") arts.push("accent");
        else if (c === "@") fermata = true;
        else if (c === "t") tongue = "T";
        else if (c === "k") tongue = "K";
        else if (c === "g") gray = true;
        else if (c === "a") note.arpeggio = true;
        else if (c === "z") tremolo += 1;
        else if (c === "R") trillEnd = true;
        else if (c in TECHNIQUE_LETTER) techniques.push(TECHNIQUE_LETTER[c]);
      }
      if (arts.length) note.articulations = arts;
      if (fermata) note.fermata = true;
      if (tongue) note.tongue = tongue;
      if (gray) note.gray = true;
      if (techniques.length) note.techniques = techniques;
      if (tremolo > 0) note.tremolo = Math.min(3, tremolo);
      if (trillEnd) note.trillEnd = true;
      if (fngDigit) note.fingering = fngDigit;
      if (custom) note.mark = custom.slice(1, -1);
      if (gBefore?.length) note.graceBefore = gBefore;
      if (gAfter?.length) note.graceAfter = gAfter;
      ev = note;
    }
    if (currentGroup) {
      ev.groupId = currentGroup.id;
      currentGroup.memberIds.push(id);
    }
    if (pendingTie) {
      if (lastNoteId && ev.kind === "note") addTie(lastNoteId, id, "tie");
      else errors.push(`\u5EF6\u97F3\u7EBF\u5FC5\u987B\u8FDE\u63A5\u4E24\u4E2A\u97F3\u7B26\uFF1A${core}`);
    }
    pendingTie = tieMark === "~";
    events.push(ev);
    byId.set(id, ev);
    if (ev.kind === "note") {
      lastNoteId = id;
      const s = slurStack[slurStack.length - 1];
      if (s) {
        if (s.last && s.last !== id) {
          addTie(s.last, id, "slur", s.id);
          s.chain.push([s.last, id]);
        }
        s.last = id;
        s.notes += 1;
      }
    } else {
      lastNoteId = null;
    }
  };
  const openSlur = () => {
    slurStack.push({ last: null, notes: 0, id: `s${++slurSeq}`, chain: [] });
  };
  const closeSlur = () => {
    const s = slurStack.pop();
    if (!s) {
      errors.push("\u591A\u4F59\u7684 )\uFF0C\u6CA1\u6709\u5BF9\u5E94\u7684 (");
      return;
    }
    if (s.notes < 2) errors.push("\u8FDE\u97F3\u7EBF\u81F3\u5C11\u8981\u62EC\u4F4F\u4E24\u4E2A\u97F3");
    const outer = slurStack[slurStack.length - 1];
    if (outer && outer.notes === 0 && !outer.last && s.chain.length) {
      outer.id = `s${++slurSeq}`;
      outer.notes = s.notes;
      for (const [a, b] of s.chain) {
        addTie(a, b, "slur", outer.id);
        outer.chain.push([a, b]);
      }
    }
  };
  const openGroup = () => {
    if (currentGroup) errors.push("\u62CD\u5185\u7EC4\u4E0D\u80FD\u5D4C\u5957");
    spanTuplet = null;
    const id = `g${++groupSeq}`;
    const g = { id, totalTicks: 0, memberIds: [] };
    groups.push(g);
    currentGroup = g;
  };
  const closeGroup = () => {
    if (!currentGroup) {
      errors.push("\u591A\u4F59\u7684 >\uFF0C\u6CA1\u6709\u5BF9\u5E94\u7684 <");
      return;
    }
    if (currentGroup.memberIds.length === 0) {
      errors.push("\u62CD\u5185\u7EC4\u4E3A\u7A7A\uFF0C< > \u4E4B\u95F4\u81F3\u5C11\u8981\u6709\u4E00\u4E2A\u97F3");
    }
    let sum = 0;
    for (const id of currentGroup.memberIds) {
      const m = byId.get(id);
      if (m && (m.kind === "note" || m.kind === "rest")) sum += m.ticks;
    }
    currentGroup.totalTicks = sum;
    if (modern) {
      const tupletN = currentGroup.tuplet;
      const span = spanTuplet && tupletN ? spanTuplet : null;
      if (span && span.explicit && tupletN) {
        errors.push(`\u8DE8\u62CD\u8FDE\u97F3 <${tupletN}:${span.spanBeats}> \u7684\u6210\u5458\u8981\u7701\u5199\u65F6\u503C\uFF0C\u4E0D\u80FD\u5E26\u9664\u6CD5/\u9644\u70B9/\u589E\u65F6\u7EBF`);
      }
      const maxTicks = span && tupletN ? span.spanTicks : !tupletN ? groupTicks(currentBeat) : TICKS_PER_BEAT;
      if (sum > maxTicks) errors.push(`\u62CD\u7EC4\u65F6\u503C\u8D85\u8FC7 ${maxTicks / TICKS_PER_BEAT} \u62CD\uFF1B${currentGroup.tuplet ?? ""} \u8FDE\u97F3\u7701\u5199\u5FC5\u987B\u662F <${currentGroup.tuplet ?? 3}: 1 2 3>\uFF0C\u5176\u4ED6\u60C5\u51B5\u8BF7\u660E\u786E\u6BCF\u97F3\u65F6\u503C`);
      if (currentGroup.tuplet && currentGroup.memberIds.length !== currentGroup.tuplet) errors.push(`${currentGroup.tuplet} \u8FDE\u97F3\u9700\u8981 ${currentGroup.tuplet} \u4E2A\u6210\u5458`);
    }
    currentGroup = null;
    spanTuplet = null;
  };
  const pushBarline = (style, partial = false, hidden = false, dashed = false) => {
    if (currentGroup) {
      errors.push("\u62CD\u5185\u7EC4\u4E0D\u5F97\u8DE8\u5C0F\u8282\uFF0C\u8BF7\u5148\u7528 > \u6536\u5C3E");
      currentGroup = null;
      spanTuplet = null;
    }
    const id = nextId();
    const ev = partial ? { id, kind: "barline", style, partial: true } : { id, kind: "barline", style };
    if (hidden) ev.hidden = true;
    if (dashed) ev.dashed = true;
    events.push(ev);
    byId.set(id, ev);
    if (!pendingTie || style === "final") lastNoteId = null;
  };
  const barrier = () => {
    if (currentGroup) {
      errors.push("\u62CD\u5185\u7EC4\u4E0D\u5F97\u8DE8\u53CD\u590D\u8BB0\u53F7\uFF0C\u8BF7\u5148\u7528 > \u6536\u5C3E");
      currentGroup = null;
      spanTuplet = null;
    }
    if (!pendingTie) lastNoteId = null;
  };
  const pushSimple = (ev) => {
    events.push(ev);
    byId.set(ev.id, ev);
  };
  const pushRepeatBarline = (repeat, times, style = "single") => {
    barrier();
    const ev = { id: nextId(), kind: "barline", style, repeat };
    if (repeat === "end") ev.times = times ?? 2;
    pushSimple(ev);
  };
  const lastBarline = () => {
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const e = events[i];
      if (e.kind === "barline") return e;
    }
    return void 0;
  };
  const markVolta = (numbers, open) => {
    const bar = lastBarline();
    if (!bar) {
      errors.push(`\u623F\u5B50 [${numbers.join(",")}] \u524D\u9762\u6CA1\u6709\u5C0F\u8282\u7EBF\uFF08\u623F\u5B50\u8981\u5199\u5728\u5C0F\u8282\u7EBF\u540E\u9762\uFF0C\u5982 | [1] \u2026\uFF09`);
      return;
    }
    if (bar.volta) {
      errors.push(
        `\u7B2C ${bar.volta.join(",")} \u623F\u4E0E [${numbers.join(",")}] \u623F\u4E4B\u95F4\u7F3A\u5C11\u5C0F\u8282\u7EBF\uFF08\u4E24\u4E2A\u623F\u5B50\u5FC5\u987B\u5404\u81EA\u8D77\u5728\u4E00\u6839\u5C0F\u8282\u7EBF\u4E0A\uFF09`
      );
      return;
    }
    bar.volta = numbers;
    if (open) bar.voltaOpen = true;
  };
  const protectTextParen = (s) => s.replace(/\(([^()]*)\)/g, (whole, inner) => /\s/.test(inner) && /[\u4e00-\u9fffA-Za-z]/.test(inner) && !/[\d/^~.<>|#{}[\]$:@]/.test(inner) ? whole.replace(/\s+/g, "\0") : whole);
  for (let bodyIdx = 0; bodyIdx < body.length; bodyIdx++) {
    const line = body[bodyIdx];
    const lineNo = bodyLineNo[bodyIdx] ?? bodyIdx + 1;
    const eventStart = events.length;
    errors.ctx = { line: lineNo };
    const tokens = protectTextParen(line.replace(/~(?=\s*[0-7Xx])/g, "~ ")).split(/\s+/).filter(Boolean).flatMap((t) => /^\|(?:散|拍|速\d|音\d|同[\d,，\-—~至]|分|换行|分页|V)/.test(t) ? ["|", t.slice(1)] : [t]).map((t) => t.replace(/\u0000/g, " "));
    for (let raw of tokens) {
      let lastTimedId;
      for (let k = events.length - 1; k >= 0 && k >= events.length - 12; k -= 1) {
        if (events[k].kind === "note" || events[k].kind === "rest") {
          lastTimedId = events[k].id;
          break;
        }
      }
      errors.ctx = { line: lineNo, token: raw, eventId: lastTimedId };
      if (raw === "\uFF08" || raw === "\uFF09") {
        const id = nextId();
        const ev = {
          id,
          kind: "directive",
          type: "paren",
          value: raw === "\uFF08" ? "(" : ")"
        };
        events.push(ev);
        byId.set(id, ev);
        continue;
      }
      const deco = /^\(([^()]+)\)$/.exec(raw);
      if (deco && /[^\d\s/^~.vVtT<>|#\-]/.test(deco[1])) {
        const id = nextId();
        const ev = { id, kind: "directive", type: "text", value: deco[1] };
        events.push(ev);
        byId.set(id, ev);
        continue;
      }
      const opens = [];
      while (raw.startsWith("(") || raw.startsWith("<")) {
        opens.push(raw[0] === "(" ? "slur" : "group");
        raw = raw.slice(1);
      }
      for (const t of opens) {
        if (t === "slur") openSlur();
        else openGroup();
      }
      const closes = [];
      while (raw.endsWith(")") || raw.endsWith(">") && (topGroup() !== null || raw.length === 1)) {
        closes.push(raw[raw.length - 1] === ")" ? "slur" : "group");
        raw = raw.slice(0, -1);
      }
      closes.reverse();
      const mids = [];
      {
        let rest = "";
        for (const ch of raw) {
          if (ch === "(" || ch === ")") mids.push(ch);
          else rest += ch;
        }
        raw = rest;
      }
      const tupletTok = /^(\d+):(\d+(?:\.\d+)?)?$/.exec(raw);
      if (raw !== "" && tupletTok) {
        const g = topGroup();
        if (g && g.memberIds.length === 0) {
          const n = Number(tupletTok[1]);
          if (!Number.isInteger(n) || n < 2 || n > MAX_TUPLET_NOTES) {
            errors.push(`\u8FDE\u97F3\u6807\u53F7\u65E0\u6548\uFF1A<${raw}>\uFF08\u8FDE\u97F3\u6570\u987B\u4E3A 2\u2013${MAX_TUPLET_NOTES} \u7684\u6574\u6570\uFF09`);
          } else {
            g.tuplet = n;
            if (tupletTok[2] !== void 0) {
              const spanBeats = Number(tupletTok[2]);
              const spanTicks = spanBeats * TICKS_PER_BEAT;
              if (!Number.isFinite(spanBeats) || spanBeats < 1 || spanBeats > MAX_TUPLET_SPAN_BEATS || !Number.isInteger(spanTicks) || spanTicks < n) {
                errors.push(`\u8FDE\u97F3\u6807\u53F7\u65E0\u6548\uFF1A<${raw}>`);
              } else {
                spanTuplet = { n, spanTicks, spanBeats, used: 0, explicit: false };
              }
            }
          }
          raw = "";
        }
      }
      let graceBefore;
      let graceAfter;
      if (raw !== "|{partial}" && raw !== "") {
        if (raw.startsWith("{")) {
          const end = raw.indexOf("}");
          if (end < 0) {
            errors.push(`\u501A\u97F3\u7F3A\u5C11\u53F3\u82B1\u62EC\u53F7\uFF1A${raw}`);
          } else {
            graceBefore = parseGraceNotes(raw.slice(1, end)) ?? void 0;
            if (!graceBefore) errors.push(`\u501A\u97F3\u5199\u6CD5\u65E0\u6CD5\u8BC6\u522B\uFF08\u5E94\u4E3A {5} \u6216 {65}\uFF09\uFF1A${raw}`);
            raw = raw.slice(end + 1);
          }
        }
        if (raw.endsWith("}") && !raw.startsWith("|")) {
          const start = raw.lastIndexOf("{");
          if (start < 0) {
            errors.push(`\u501A\u97F3\u7F3A\u5C11\u5DE6\u82B1\u62EC\u53F7\uFF1A${raw}`);
          } else {
            graceAfter = parseGraceNotes(raw.slice(start + 1, -1)) ?? void 0;
            if (!graceAfter) errors.push(`\u501A\u97F3\u5199\u6CD5\u65E0\u6CD5\u8BC6\u522B\uFF08\u5E94\u4E3A {5} \u6216 {65}\uFF09\uFF1A${raw}`);
            raw = raw.slice(0, start);
          }
        }
      }
      if (raw !== "") {
        if (raw === "V") {
          const bar = events[events.length - 1];
          if (bar?.kind !== "barline") errors.push("\u300CV\u300D\u6362\u6C14\u9700\u8981\u7D27\u63A5\u5C0F\u8282\u7EBF\u4E66\u5199");
          else bar.breath = true;
        } else if (raw === "\u6563") {
          const bar = events[events.length - 1];
          if (bar?.kind !== "barline") errors.push("\u300C\u6563\u300D\u9700\u8981\u7D27\u63A5\u5C0F\u8282\u7EBF\u4E66\u5199");
          else bar.free = true;
        } else if (/^同/.test(raw)) {
          const bar = events[events.length - 1];
          if (bar?.kind !== "barline") errors.push("\u300C\u540C\u300D\u9700\u8981\u7D27\u63A5\u5C0F\u8282\u7EBF\u4E66\u5199");
          else {
            const targets = parseUnisonTargets(raw.slice(1));
            if (!targets) errors.push(`\u9F50\u5531\u58F0\u90E8\u5199\u6CD5\u4E0D\u5408\u6CD5\uFF08\u5E94\u4E3A \u540C2-3 / \u540C2,3 / \u540C2\uFF09\uFF1A${raw}`);
            else bar.unisonAfter = targets;
          }
        } else if (raw === "\u5206") {
          const bar = events[events.length - 1];
          if (bar?.kind !== "barline") errors.push("\u300C\u5206\u300D\u9700\u8981\u7D27\u63A5\u5C0F\u8282\u7EBF\u4E66\u5199");
          else bar.splitAfter = true;
        } else if (/^拍/.test(raw) || /^速\d/.test(raw) || /^音\d/.test(raw) || raw === "\u6362\u884C" || raw === "\u5206\u9875") {
          const bar = events[events.length - 1];
          if (!modern || bar?.kind !== "barline") errors.push(`${raw} \u9700\u8981 @format 3\uFF0C\u5E76\u7D27\u63A5\u5C0F\u8282\u7EBF\u4E66\u5199`);
          else if (raw.startsWith("\u62CD")) {
            const beat = raw.slice(1);
            if (!validMeter(beat)) errors.push(`\u62CD\u53F7\u4E0D\u5408\u6CD5\uFF1A${beat}`);
            else {
              bar.beatAfter = beat;
              currentBeat = beat;
            }
          } else if (raw.startsWith("\u901F")) {
            const bpm = Number(raw.slice(1));
            if (!Number.isFinite(bpm) || bpm < 20 || bpm > 300) errors.push(`\u901F\u5EA6\u4E0D\u5408\u6CD5\uFF08\u5E94\u4E3A 20-300\uFF09\uFF1A${raw}`);
            else bar.bpmAfter = bpm;
          } else if (raw.startsWith("\u97F3")) {
            const patch = Number(raw.slice(1));
            if (!Number.isInteger(patch) || patch < 0 || patch > 255) errors.push(`\u97F3\u8272\u53F7\u4E0D\u5408\u6CD5\uFF08\u5E94\u4E3A 0-255 \u7684\u6574\u6570\uFF09\uFF1A${raw}`);
            else bar.patchAfter = patch;
          } else bar.breakAfter = raw === "\u5206\u9875" ? "page" : "line";
        } else if (raw === "cresc[" || raw === "dim[") {
          if (!modern) errors.push("\u8DE8\u97F3\u529B\u5EA6\u8303\u56F4\u9700\u8981 @format 3");
          else if (hairpinStart) errors.push("\u6E10\u5F3A/\u6E10\u5F31\u8303\u56F4\u4E0D\u80FD\u5D4C\u5957");
          else hairpinStart = { kind: raw === "cresc[" ? "cresc" : "dim", from: events.length };
        } else if (raw === "]hairpin") {
          if (!hairpinStart) errors.push("\u529B\u5EA6\u8303\u56F4\u7F3A\u5C11 cresc[ \u6216 dim[");
          else {
            const notes = events.slice(hairpinStart.from).filter((e) => e.kind === "note");
            if (notes.length < 2) errors.push("\u8DE8\u97F3\u529B\u5EA6\u8303\u56F4\u81F3\u5C11\u9700\u8981\u4E24\u4E2A\u97F3\u7B26");
            else {
              notes[0].hairpin = hairpinStart.kind;
              notes[0].hairpinTo = notes[notes.length - 1].id;
            }
            hairpinStart = null;
          }
        } else if (raw === "8va[" || raw === "8vb[" || raw === "con8[" || raw === "con8b[") {
          if (!modern) errors.push("\u9AD8\u4F4E\u516B\u5EA6\u6F14\u594F\u6BB5\u9700\u8981 @format 3");
          else if (octavaStart) errors.push("\u9AD8\u4F4E\u516B\u5EA6\u6F14\u594F\u6BB5\u4E0D\u80FD\u5D4C\u5957");
          else
            octavaStart = {
              kind: raw === "8va[" ? "va" : raw === "8vb[" ? "vb" : raw === "con8[" ? "con-va" : "con-vb",
              from: events.length
            };
        } else if (raw === "]8") {
          if (!octavaStart) errors.push("\u9AD8\u4F4E\u516B\u5EA6\u6F14\u594F\u6BB5\u7F3A\u5C11 8va[ / 8vb[ / con8[");
          else {
            const notes = events.slice(octavaStart.from).filter((e) => e.kind === "note");
            if (notes.length < 1) errors.push("\u9AD8\u4F4E\u516B\u5EA6\u6F14\u594F\u6BB5\u81F3\u5C11\u9700\u8981\u4E00\u4E2A\u97F3\u7B26");
            else {
              notes[0].octava = octavaStart.kind;
              notes[0].octavaTo = notes[notes.length - 1].id;
            }
            octavaStart = null;
          }
        } else if (/^0\*([1-9]\d{0,2})$/.test(raw)) {
          const n = Number(/^0\*(\d+)$/.exec(raw)[1]);
          const mt = Math.round(beatsPerMeasure(currentBeat) * TICKS_PER_BEAT);
          for (let i = 0; i < n; i += 1) {
            if (i > 0) {
              pushBarline("single", false, true);
              events[events.length - 1].multibarDiv = true;
            }
            const rest = {
              id: nextId(),
              kind: "rest",
              ticks: mt,
              ...i === 0 ? { multibar: n } : { multibarCont: true }
            };
            events.push(rest);
            byId.set(rest.id, rest);
          }
        } else if (raw === "%") {
          if (currentGroup) errors.push("\u5C0F\u8282\u53CD\u590D\u53F7\u4E0D\u80FD\u5199\u5728\u62CD\u5185\u7EC4 < > \u91CC");
          else {
            const rest = {
              id: nextId(),
              kind: "rest",
              ticks: Math.round(beatsPerMeasure(currentBeat) * TICKS_PER_BEAT),
              repeatBar: true
            };
            events.push(rest);
            byId.set(rest.id, rest);
          }
        } else if (raw === "|*") pushBarline("single", false, true);
        else if (raw === "|~" || raw === "\xA6") pushBarline("single", false, false, true);
        else if (raw === "|") pushBarline("single");
        else if (raw === "||") pushBarline("final");
        else if (raw === "\u2016" || raw === "|||") pushBarline("double");
        else if (raw === "|{partial}") pushBarline("single", true);
        else if (raw === "'") {
          errors.push("\u4E0D\u518D\u652F\u6301\u6362\u6C14\u8BB0\u53F7 '\uFF08\u8BF7\u6539\u7528\u97F3\u7B26\u540E\u7F00 V\uFF0C\u5982 5V\uFF09");
        } else if (/^转\s*(\S+)$/.test(raw)) {
          const mKey = /^转\s*(\S+)$/.exec(raw);
          const norm = normalizeKey(mKey[1]);
          if (norm) pendingKey = norm;
          else errors.push(`\u8F6C\u8C03\u8BB0\u53F7\u65E0\u6CD5\u8BC6\u522B\uFF08\u5E94\u4E3A 1=C \u5F62\u5F0F\uFF09\uFF1A${raw}`);
        } else if (DYNAMIC_RE.test(raw)) {
          const id = nextId();
          const ev = { id, kind: "directive", type: "dynamic", value: raw };
          events.push(ev);
          byId.set(id, ev);
        } else if (raw === "|:") {
          pushRepeatBarline("start");
        } else if (raw === ":||:") {
          pushRepeatBarline("both");
        } else if (/^:\|\|?(\d*)$/.test(raw)) {
          const final = raw.includes("||");
          const times = raw.match(/\d+$/)?.[0];
          pushRepeatBarline("end", times ? Number(times) : 2, final ? "final" : "single");
        } else if (/^\[\d+(,\d+)*\]$/.test(raw)) {
          markVolta(raw.slice(1, -1).split(",").map(Number), false);
        } else if (/^\[\d+(,\d+)*$/.test(raw)) {
          markVolta(raw.slice(1).split(",").map(Number), true);
        } else if (/^\$(s|x|t|f|ds|dc)$/i.test(raw)) {
          const mark = { s: "segno", x: "coda", t: "tocoda", f: "fine", ds: "ds", dc: "dc" }[raw.slice(1).toLowerCase()];
          const id = nextId();
          const ev = { id, kind: "jump", mark };
          events.push(ev);
          byId.set(id, ev);
        } else if (raw.startsWith("$")) {
          errors.push(
            `\u8DF3\u8F6C\u8BB0\u53F7\u65E0\u6CD5\u8BC6\u522B\uFF1A${raw}\uFF08\u53EF\u7528 $s=\u{1D10B} \xB7 $x=\u2295 \xB7 $t=To\u2295 \xB7 $f=Fine \xB7 $ds=D.S. \xB7 $dc=D.C.\uFF09`
          );
        } else if (/^\[[^[\]]*\]?$/.test(raw)) {
          errors.push(`\u81EA\u5B9A\u4E49\u8BB0\u53F7\u8981\u5199\u5728\u97F3\u7B26\u540E\u9762\uFF08\u5982 5[\u6ED1]\uFF09\uFF0C\u4E0D\u80FD\u5355\u72EC\u6210\u8BB0\u53F7\uFF1A${raw}`);
        } else if (raw.endsWith("]") && NOTE_RE.test(raw)) {
          pushTimed(raw, graceBefore, graceAfter);
        } else if (/[()\u4e00-\u9fff]/.test(raw)) {
          errors.push(
            `( ) \u9700\u8981\u6210\u5BF9\u5199\u5728\u540C\u4E00\u4E2A\u8BB0\u53F7\u91CC\uFF1A\u6807\u6CE8\u6BB5\u843D\u7528 (\u524D\u594F) \u8FD9\u79CD\u7EAF\u6587\u5B57\uFF1B\u8FDE\u97F3\u7EBF\u8981\u5305\u4F4F\u97F3\u7B26\uFF0C\u5982 (5 6 5)\u3002\u6536\u5230\u7684\u662F\uFF1A${raw}`
          );
        } else if (/^8(?:[.\-/]|$)/.test(raw)) {
          const at = events.length;
          pushTimed(`0${raw.slice(1)}`, graceBefore, graceAfter, true);
          const last = events[at];
          if (last?.kind !== "rest") errors.push(`\u9690\u85CF\u4F11\u6B62\u5199\u6CD5\u65E0\u6CD5\u8BC6\u522B\uFF1A${raw}`);
        } else {
          pushTimed(raw, graceBefore, graceAfter);
        }
      }
      for (const m of mids) {
        if (m === ")") {
          closeSlur();
        } else {
          openSlur();
          const s = slurStack[slurStack.length - 1];
          if (s && lastNoteId) {
            s.last = lastNoteId;
            s.notes = 1;
          }
        }
      }
      for (const t of closes) {
        if (t === "slur") closeSlur();
        else closeGroup();
      }
    }
    const ids = events.slice(eventStart).map((e) => e.id);
    if (ids.length) lineEvents[lineNo] = ids;
  }
  for (let i = slurStack.length - 1; i >= 0; i -= 1) {
    errors.push("\u8C31\u9762\u7ED3\u675F\u65F6 ( \u672A\u95ED\u5408");
    slurStack.pop();
  }
  if (currentGroup) {
    errors.push("\u8C31\u9762\u7ED3\u675F\u65F6 < \u672A\u95ED\u5408");
    closeGroup();
  }
  if (hairpinStart) errors.push("\u6E10\u5F3A/\u6E10\u5F31\u8303\u56F4\u7F3A\u5C11 ]hairpin \u6536\u5C3E");
  if (octavaStart) errors.push("\u9AD8\u4F4E\u516B\u5EA6\u6F14\u594F\u6BB5\u7F3A\u5C11 ]8 \u6536\u5C3E");
  if (events.length === 0 && hasBody) errors.push("\u8C31\u9762\u4E3A\u7A7A");
  if (pendingKey) {
    errors.push(`\u8F6C\u8C03\u8BB0\u53F7 \u8F6C${pendingKey} \u540E\u9762\u6CA1\u6709\u97F3\u7B26\uFF0C\u65E0\u6CD5\u751F\u6548\uFF08\u8F6C\u8C03\u5FC5\u987B\u5199\u5728\u5B83\u751F\u6548\u7684\u7B2C\u4E00\u4E2A\u97F3\u524D\u9762\uFF09`);
    pendingKey = void 0;
  }
  {
    const kept = [];
    for (let i = 0; i < events.length; i += 1) {
      const e = events[i];
      const next = events[i + 1];
      if (e.kind === "directive" && e.type === "dynamic" && next && next.kind === "note") {
        if (e.value === "cresc" || e.value === "dim") {
          next.hairpin = e.value;
          continue;
        }
        if (!next.dynamic) {
          next.dynamic = e.value;
          continue;
        }
      }
      kept.push(e);
    }
    events.length = 0;
    events.push(...kept);
  }
  let score2 = events.length || modern ? { version: 2, meta, events, groups, ...modern ? { format: 3 } : {} } : null;
  if (score2 && lyricNumbers.size) {
    const applied = applyLyrics(score2, Array.from({ length: lyrics.length }, (_, i) => lyrics[i] ?? ""));
    score2 = applied.score;
    errors.push(...applied.errors);
  }
  if (score2 && linkNumbers.size) {
    const applied = applyLyricLinks(score2, Array.from({ length: lyricLinks.length }, (_, i) => lyricLinks[i] ?? ""));
    score2 = applied.score;
    errors.push(...applied.errors);
  }
  return {
    // 解析出口兜底：旧版本残留 / 外部工具带入的 tick+附点矛盾状态就地修复，
    // 后续序列化 / 校验 / 播放看到的都是可写回的干净数据
    score: score2 ? healDurations(score2) : score2,
    errors,
    issues: errors.issues,
    lineEvents
  };
}
function renderDuration(ticks, dot) {
  const dots = dot ?? 0;
  const shape = decodeDslDuration(ticks, dots) ?? normalizeDslDuration(ticks, dots);
  if (!shape) return "";
  const div = TICK_DIVISIONS[shape.base];
  let s = dots === 1 ? "." : dots === 2 ? ".." : "";
  if (div !== 1) s += `/${div}`;
  return s + "-".repeat(shape.dashes);
}
function renderTimed(ev, tieOut, modern = false, explicitDuration = false, omitDuration = false) {
  let duration = "";
  if (!omitDuration) {
    try {
      const writableDot = normalizeDslDuration(ev.ticks, ev.dot ?? 0)?.dot ?? (ev.dot ?? 0);
      duration = renderDuration(ev.ticks, writableDot);
    } catch (err) {
      console.warn("[serializeDsl] \u65F6\u503C\u65E0\u5BF9\u5E94\u5199\u6CD5\uFF0C\u9000\u56DE\u65E0\u65F6\u503C\u8BB0\u53F7", ev.ticks, ev.dot, err);
    }
    duration = duration || (explicitDuration ? "/1" : "");
  }
  const short = modern ? duration.replace(/\/(2|4|8)(?!\d)/g, (_, n2) => "/".repeat(Math.log2(Number(n2)))) : duration;
  if (ev.kind === "rest") {
    if (ev.repeatBar) return "%";
    if (ev.multibar) return `0*${ev.multibar}`;
    return `${ev.x ? "X" : ev.hidden ? "8" : "0"}${short}${ev.gray ? "g" : ""}`;
  }
  const n = ev;
  const marks = n.octave > 0 ? "^".repeat(n.octave) : "v".repeat(-n.octave);
  const acc = n.accidental ? accidentalDsl(n.accidental) : "";
  const body = `${acc}${n.degree}${marks}${short}`;
  const arts = (n.articulations ?? []).map(
    (a) => a === "staccato" ? "!" : a === "tenuto" ? "=" : a === "accent" ? ">" : ""
  ).join("");
  const ferm = n.fermata ? "@" : "";
  const tong = n.tongue === "K" ? "k" : n.tongue === "T" ? "t" : "";
  const gray = n.gray ? "g" : "";
  const tech = (n.techniques ?? []).map((v) => TECHNIQUE_OF[v] ?? "").join("");
  const arp = n.arpeggio ? "a" : "";
  const trem = n.tremolo ? "z".repeat(n.tremolo) : "";
  const trEnd = n.trillEnd ? "R" : "";
  const fng = n.fingering ? `'${n.fingering}` : "";
  const cust = n.mark && /^[^[\]]{1,4}$/.test(n.mark) ? `[${n.mark}]` : "";
  const gb = n.graceBefore?.length ? `{${n.graceBefore.map(renderGraceNote).join("")}}` : "";
  const ga = n.graceAfter?.length ? `{${n.graceAfter.map(renderGraceNote).join("")}}` : "";
  return `${gb}${body}${tieOut ? "~" : ""}${arts}${ferm}${tong}${tech}${arp}${trem}${trEnd}${fng}${cust}${gray}${ga}`;
}
function serializeDsl(score2) {
  const cues = serializeCues(score2.cues, score2.events);
  if (score2.part || score2.parts?.length) {
    const parts = scoreParts(score2);
    const header = serializeSingle(partScore(score2, parts[0].id)).split("\n\n")[0];
    return `${header}

${parts.map((part) => {
      const body = serializeSingle(partScore(score2, part.id)).split("\n\n").slice(1).join("\n\n");
      const names = part.lyricNames?.length ? `
@lyricNames ${JSON.stringify(part.lyricNames)}` : "";
      const colors = part.lyricColors?.some((c) => c) ? `
@lyricColors ${JSON.stringify(part.lyricColors)}` : "";
      const staff = part.staffInstrument || part.staffClef ? `
@staff ${part.staffInstrument ?? "concert"} ${part.staffClef ?? "auto"}` : "";
      const patchLine = part.patch !== void 0 && part.patch !== score2.meta.patch ? `
@patch ${part.patch}` : "";
      const octLine = part.patchOctave !== void 0 && part.patchOctave !== score2.meta.patchOctave ? `
@patchOct ${part.patchOctave}` : "";
      const hideLine = part.hidden ? "\n@hidden on" : "";
      return `@part ${part.id} ${JSON.stringify(part.name)}
@mix ${part.gain} ${part.muted ? "off" : "on"} ${part.solo ? "solo" : "all"}${patchLine}${octLine}${hideLine}${staff}${names}${colors}
${body}`;
    }).join("\n\n")}${cues}`;
  }
  return serializeSingle(score2) + cues;
}
function locateAnchorId(events, measure, nth) {
  let measureNo = 1;
  let seenTimed = false;
  let count = 0;
  for (const e of events) {
    if (e.kind === "note" || e.kind === "rest") {
      seenTimed = true;
      if (measureNo === measure) {
        count += 1;
        if (count === nth) return e.id;
      }
      continue;
    }
    if (e.kind === "barline" && seenTimed) measureNo += 1;
  }
  return null;
}
function anchorIdToText(events, anchorId) {
  let measureNo = 1;
  let seenTimed = false;
  let count = 0;
  for (const e of events) {
    if (e.kind === "note" || e.kind === "rest") {
      seenTimed = true;
      count += 1;
      if (e.id === anchorId) return `${measureNo}/${count}`;
      continue;
    }
    if (e.kind === "barline" && seenTimed) {
      measureNo += 1;
      count = 0;
    }
  }
  return null;
}
function serializeCues(cues, events) {
  if (!cues?.length) return "";
  const anchor = (c) => {
    if (c.anchorId) return anchorIdToText(events, c.anchorId);
    if (c.anchorStart !== void 0) return c.anchorStart === (c.anchorEnd ?? c.anchorStart) ? `${c.anchorStart}` : `${c.anchorStart}-${c.anchorEnd ?? c.anchorStart}`;
    return null;
  };
  const parts = [];
  for (const c of cues) {
    const a = anchor(c);
    if (!a) continue;
    parts.push(`@\u5C0F\u8C31 ${a}${c.name ? ` ${JSON.stringify(c.name)}` : ""}
${c.text}`);
  }
  return parts.length ? `

${parts.join("\n\n")}` : "";
}
function serializeSingle(score2) {
  const head = [
    `@title ${score2.meta.title}`,
    `@key ${score2.meta.key}`,
    `@beat ${score2.meta.beat}`,
    `@bpm ${score2.meta.bpm}`,
    `@patch ${score2.meta.patch}`
  ];
  if (score2.format === 3) head.unshift("@format 3");
  if (score2.meta.patchOctave) head.push(`@patchOct ${score2.meta.patchOctave}`);
  if (score2.meta.patchName) head.push(`@patchName ${score2.meta.patchName}`);
  if (score2.meta.sub) head.push(`@sub ${score2.meta.sub}`);
  for (const line of score2.meta.notes ?? []) {
    if (line) head.push(`@note ${line}`);
  }
  if (score2.meta.fontSize !== void 0) head.push(`@size ${score2.meta.fontSize}`);
  if (score2.meta.letterSpacing !== void 0) head.push(`@space ${score2.meta.letterSpacing}`);
  if (score2.meta.lineGap !== void 0) head.push(`@lineGap ${score2.meta.lineGap}`);
  const mn = measureNumberMode(score2.meta);
  if (mn === "none") head.push("@measureNo off");
  else if (mn === "line-ends") head.push("@measureNo line-ends");
  const byId = new Map(score2.events.map((e) => [e.id, e]));
  const nextOf = /* @__PURE__ */ new Map();
  score2.events.forEach((e, i) => {
    let j = i + 1;
    while (score2.events[j]?.kind === "barline") {
      const bar = score2.events[j];
      if (bar.style === "final" || bar.repeat || bar.volta) break;
      j += 1;
    }
    if (j < score2.events.length) nextOf.set(e.id, score2.events[j]);
  });
  const tieOut = (from) => {
    if (from.kind !== "note") return false;
    const next = nextOf.get(from.id);
    if (!next) return false;
    return (from.ties ?? []).some((t) => t.to === next.id && t.kind === "tie");
  };
  const outSlurOf = /* @__PURE__ */ new Map();
  const inSlurOf = /* @__PURE__ */ new Map();
  for (const e of score2.events) {
    if (e.kind !== "note") continue;
    for (const t of e.ties ?? []) {
      if (t.kind !== "slur") continue;
      outSlurOf.set(e.id, t);
      inSlurOf.set(t.to, t);
    }
  }
  const gOf = (t) => t.g ?? "";
  const slurHeads = /* @__PURE__ */ new Set();
  const slurTails = /* @__PURE__ */ new Set();
  for (const e of score2.events) {
    if (e.kind !== "note") continue;
    const out2 = outSlurOf.get(e.id);
    const inn = inSlurOf.get(e.id);
    if (out2 && (!inn || gOf(out2) !== gOf(inn))) slurHeads.add(e.id);
    if (inn && (!out2 || gOf(out2) !== gOf(inn))) slurTails.add(e.id);
  }
  const slurPreOf = (e) => e.kind === "note" && slurHeads.has(e.id) && !slurTails.has(e.id) ? "(" : "";
  const slurMidOf = (e) => e.kind === "note" && slurHeads.has(e.id) && slurTails.has(e.id) ? ")(" : "";
  const slurPostOf = (e) => e.kind === "note" && slurTails.has(e.id) && !slurHeads.has(e.id) ? ")" : "";
  const out = [];
  const emitted = /* @__PURE__ */ new Set();
  const hairpinEnds = /* @__PURE__ */ new Map();
  for (const e of score2.events) if (e.kind === "note" && e.hairpinTo) hairpinEnds.set(e.hairpinTo, (hairpinEnds.get(e.hairpinTo) ?? 0) + 1);
  const rangeStart = (e) => e.kind === "note" && e.hairpin && e.hairpinTo ? `${e.hairpin}[ ` : "";
  const rangeEnd = (e) => " ]hairpin".repeat(hairpinEnds.get(e.id) ?? 0);
  const octavaEnds = /* @__PURE__ */ new Map();
  for (const e of score2.events) if (e.kind === "note" && e.octavaTo) octavaEnds.set(e.octavaTo, (octavaEnds.get(e.octavaTo) ?? 0) + 1);
  const octavaStartOf = (e) => {
    if (!(e.kind === "note" && e.octava && e.octavaTo)) return "";
    return e.octava === "va" ? "8va[ " : e.octava === "vb" ? "8vb[ " : e.octava === "con-va" ? "con8[ " : "con8b[ ";
  };
  const octavaEndOf = (e) => " ]8".repeat(octavaEnds.get(e.id) ?? 0);
  const mbSkip = /* @__PURE__ */ new Set();
  {
    const evs = score2.events;
    for (let i = 0; i < evs.length; i += 1) {
      const e = evs[i];
      if (e.kind !== "rest" || !e.multibar) continue;
      let consumed = 0;
      let j = i + 1;
      while (consumed < e.multibar - 1 && j + 1 < evs.length) {
        const bar = evs[j];
        const cont = evs[j + 1];
        if (bar.kind === "barline" && bar.hidden && cont.kind === "rest" && cont.multibarCont) {
          mbSkip.add(bar.id);
          mbSkip.add(cont.id);
          consumed += 1;
          j += 2;
        } else break;
      }
    }
  }
  for (const ev of score2.events) {
    if (emitted.has(ev.id) || mbSkip.has(ev.id)) continue;
    if ((ev.kind === "note" || ev.kind === "rest") && ev.groupId) {
      const g = score2.groups.find((x) => x.id === ev.groupId && !x.auto);
      if (g && g.memberIds[0] === ev.id) {
        const members = g.memberIds.map((id) => byId.get(id)).filter((m) => !!m && (m.kind === "note" || m.kind === "rest"));
        let spanBeats = 0;
        const tupletN = g.tuplet;
        const total = g.totalTicks;
        const uniform = !!tupletN && tupletN >= 2 && Number.isFinite(total) && total > 0 && isUniformTupletTicks(total, tupletN, members.map((m) => m.ticks));
        if (score2.format === 3 && tupletN && tupletN >= 2 && tupletN <= MAX_TUPLET_NOTES && members.length === tupletN && uniform && total <= MAX_TUPLET_SPAN_BEATS * TICKS_PER_BEAT) {
          const s = total / TICKS_PER_BEAT;
          const spanText = Number(s.toFixed(6));
          if (Number.isFinite(spanText) && spanText >= 1 && spanText <= MAX_TUPLET_SPAN_BEATS && Number.isInteger(spanText * TICKS_PER_BEAT) && (s !== 1 || tupletN > MAX_DIVISION)) spanBeats = spanText;
        }
        const inner = members.map((m) => {
          const pre = slurPreOf(m);
          const midSlur = slurMidOf(m);
          const post = slurPostOf(m);
          const dyn = m.kind === "note" ? [m.dynamic, m.hairpinTo ? void 0 : m.hairpin].filter(Boolean).join(" ") : "";
          const kc = m.kind === "note" && m.keyChange ? `\u8F6C${m.keyChange} ` : "";
          return `${octavaStartOf(m)}${rangeStart(m)}${kc}${dyn ? `${dyn} ` : ""}${pre}${renderTimed(m, tieOut(m), score2.format === 3, score2.format === 3 && g.tuplet != null, spanBeats > 0)}${midSlur}${post}${rangeEnd(m)}${octavaEndOf(m)}`;
        }).join(" ");
        out.push(spanBeats > 0 ? `<${g.tuplet}:${spanBeats} ${inner}>` : `<${g.tuplet ? `${g.tuplet}: ` : ""}${inner}>`);
        members.forEach((m) => emitted.add(m.id));
        continue;
      }
      if (g) continue;
    }
    switch (ev.kind) {
      case "note":
      case "rest": {
        const pre = slurPreOf(ev);
        const midSlur = slurMidOf(ev);
        const post = slurPostOf(ev);
        const dyn = ev.kind === "note" ? [ev.dynamic, ev.hairpinTo ? void 0 : ev.hairpin].filter(Boolean).join(" ") : "";
        const kc = ev.kind === "note" && ev.keyChange ? `\u8F6C${ev.keyChange} ` : "";
        out.push(`${octavaStartOf(ev)}${rangeStart(ev)}${kc}${dyn ? `${dyn} ` : ""}${pre}${renderTimed(ev, tieOut(ev), score2.format === 3)}${midSlur}${post}${rangeEnd(ev)}${octavaEndOf(ev)}`);
        emitted.add(ev.id);
        break;
      }
      case "barline": {
        let tok;
        if (ev.hidden && ev.style === "single" && !ev.repeat) tok = "|*";
        else if (ev.dashed && ev.style === "single" && !ev.repeat && !ev.partial) tok = "|~";
        else if (ev.repeat === "start") tok = "|:";
        else if (ev.repeat === "both") tok = ":||:";
        else if (ev.repeat === "end") tok = `${ev.style === "final" ? ":||" : ":|"}${ev.times && ev.times > 2 ? ev.times : ""}`;
        else if (ev.style === "double") tok = "\u2016";
        else if (ev.style === "final") tok = "||";
        else if (ev.partial) tok = "|{partial}";
        else tok = "|";
        out.push(tok);
        if (ev.breath) out.push("V");
        if (ev.beatAfter) out.push(`\u62CD${ev.beatAfter}`);
        if (ev.bpmAfter) out.push(`\u901F${ev.bpmAfter}`);
        if (ev.patchAfter !== void 0) out.push(`\u97F3${ev.patchAfter}`);
        if (ev.free) out.push("\u6563");
        if (ev.unisonAfter?.length) out.push(`\u540C${ev.unisonAfter.join("-")}`);
        if (ev.splitAfter) out.push("\u5206");
        if (ev.breakAfter) out.push(ev.breakAfter === "page" ? "\u5206\u9875" : "\u6362\u884C");
        if (ev.volta) out.push(ev.voltaOpen ? `[${ev.volta.join(",")}` : `[${ev.volta.join(",")}]`);
        emitted.add(ev.id);
        break;
      }
      case "jump": {
        const tok = { segno: "$s", coda: "$x", tocoda: "$t", fine: "$f", ds: "$ds", dc: "$dc" }[ev.mark];
        out.push(tok);
        emitted.add(ev.id);
        break;
      }
      case "directive":
        out.push(
          ev.type === "text" ? `(${ev.value})` : ev.type === "paren" ? ev.value === "(" ? "\uFF08" : "\uFF09" : ev.value
        );
        emitted.add(ev.id);
        break;
      default:
        break;
    }
  }
  const rows = lyricRows(score2).map((row, i) => `\u6B4C\u8BCD${i + 1}: ${row}`);
  rows.push(...lyricLinkRows(score2).flatMap((row, i) => row ? [`\u6B4C\u8BCD\u7EBF${i + 1}: ${row}`] : []));
  return `${head.join("\n")}

${out.join(" ")}
${rows.length ? `${rows.join("\n")}
` : ""}`;
}

// src/v2/staffInk.ts
function staffAccWidth(mark, sp, grace = false) {
  if (!mark) return 0;
  const count = mark === "\u{1D12A}" || mark === "\u{1D12B}" ? 1.4 : Array.from(mark).length;
  return sp * ((grace ? 1.05 : 1.45) * count + 0.25);
}
function staffGraceInk(notes, glyph, key, mode, instrument, state) {
  const sp = Math.max(6, glyph.fontSize / 2.8);
  const pitchKey = writtenKey(key, mode, instrument);
  let width = 0;
  const placed = notes.map((note) => {
    const pitch = writtenPitch(legacyPitch(note.degree, note.octave, key, note.accidental), mode, instrument);
    const identity = `${pitch.step}:${pitch.octave}`;
    const old = state.get(identity) ?? keyAlter(pitchKey, pitch.step);
    const accMark = old === pitch.alter ? "" : accidentalGlyph(pitch.alter);
    state.set(identity, pitch.alter);
    const accW = staffAccWidth(accMark, sp, true);
    const x = width + accW + glyph.graceW * 0.35;
    width += glyph.graceW + accW;
    return { pitch, accMark, x };
  });
  return { notes: placed, width };
}
function measureStaffInk(score2, glyph, mode) {
  const instrument = score2.part?.staffInstrument;
  const sp = Math.max(6, glyph.fontSize / 2.8);
  const pitches = /* @__PURE__ */ new Map();
  let key = score2.meta.key;
  for (const event of score2.events) {
    if (event.kind !== "note") continue;
    key = event.keyChange ?? key;
    pitches.set(event.id, writtenPitch(legacyPitch(event.degree, event.octave, key, event.accidental), mode, instrument));
  }
  const tiedInto = /* @__PURE__ */ new Set();
  for (const event of score2.events) {
    if (event.kind !== "note") continue;
    const from = pitches.get(event.id);
    for (const tie of event.ties ?? []) {
      const to = pitches.get(tie.to);
      if (tie.kind === "tie" && to && from.step === to.step && from.octave === to.octave && from.alter === to.alter) tiedInto.add(tie.to);
    }
  }
  const result = /* @__PURE__ */ new Map();
  const state = /* @__PURE__ */ new Map();
  key = score2.meta.key;
  for (const event of score2.events) {
    if (event.kind === "barline") state.clear();
    if (event.kind !== "note") continue;
    if (event.keyChange) {
      key = event.keyChange;
      state.clear();
    }
    const before = staffGraceInk(event.graceBefore ?? [], glyph, key, mode, instrument, state).width;
    const pitch = pitches.get(event.id);
    const identity = `${pitch.step}:${pitch.octave}`;
    const old = state.get(identity) ?? keyAlter(writtenKey(key, mode, instrument), pitch.step);
    const mark = tiedInto.has(event.id) || old === pitch.alter && event.accidental !== "\u266E" ? "" : accidentalGlyph(pitch.alter);
    if (!tiedInto.has(event.id)) state.set(identity, pitch.alter);
    const after = staffGraceInk(event.graceAfter ?? [], glyph, key, mode, instrument, state).width;
    result.set(event.id, {
      accW: staffAccWidth(mark, sp),
      before: before ? before + glyph.graceGap : 0,
      after: after ? after + sp * 1.5 : 0
    });
  }
  return result;
}

// src/v2/spacing.ts
function letterGapOf(space) {
  const s = Math.max(-20, Math.min(20, Number.isFinite(space) ? space : 0));
  return s < 0 ? 10 + 0.35 * s : 10 + 0.5 * s;
}
var GAP_REFERENCE_BEAT_PX = 33.6;
function gapScaleOf(beatPx) {
  return Math.max(0.1, Math.min(3, beatPx / GAP_REFERENCE_BEAT_PX));
}
function balancedBreaks(units, available, compressionPenalty = 45) {
  const cost = new Array(units.length + 1).fill(Infinity);
  const next = new Array(units.length).fill(0);
  cost[units.length] = 0;
  for (let from = units.length - 1; from >= 0; from--) {
    const budget = Math.max(1, available - (units[from].lead ?? 0));
    let ideal = 0;
    let min = 0;
    for (let to = from; to < units.length; to++) {
      ideal += units[to].ideal;
      min += units[to].min;
      if (min > budget && to > from) break;
      const last = to === units.length - 1;
      const ratio = ideal / budget;
      const ragged = last && ratio < 0.6;
      const stretch = Math.max(0, 1 / ratio - 1);
      const rowCost = 1 + (ragged ? 3 * Math.pow(1 - ratio, 2) : 12 * stretch * stretch) + compressionPenalty * Math.pow(Math.max(0, ratio - 1), 2) + (last ? 0 : units[to].penalty ?? 0);
      if (rowCost + cost[to + 1] < cost[from]) {
        cost[from] = rowCost + cost[to + 1];
        next[from] = to + 1;
      }
      if (units[to].forced || min > budget) break;
    }
  }
  const starts = [];
  for (let at = 0; at < units.length; at = Math.max(at + 1, next[at])) starts.push(at);
  return starts;
}
function fitSpacing(units, available, justify, maxScale = 1.3) {
  const ideal = units.reduce((sum, u) => sum + u.ideal, 0);
  const min = units.reduce((sum, u) => sum + u.min, 0);
  if (ideal > available) {
    const shrink = Math.min(1, (ideal - available) / Math.max(1, ideal - min));
    return units.map((u) => u.ideal - (u.ideal - u.min) * shrink);
  }
  if (!justify) return units.map((u) => u.ideal);
  const target = Number.isFinite(maxScale) ? Math.min(available, ideal * Math.max(1, maxScale)) : available;
  const weight = units.reduce((sum, u) => sum + u.weight, 0);
  return units.map((u) => u.ideal + (target - ideal) * u.weight / Math.max(1, weight));
}
function positionDashes(items, glyph) {
  for (const item of items) {
    if (item.dashXs || !item.dashes) continue;
    const start = item.x + (item.accW ?? 0) + (item.graceInk ?? 0) + glyph.pad + glyph.nominalWidth + 5;
    const cell = Math.max((item.x + item.w - 6 * glyph.fontSize / 21 - start) / item.dashes, glyph.dashW + 2);
    item.dashXs = Array.from({ length: item.dashes }, (_, d) => start + cell * (d + 0.5));
  }
}
function addPlaybackAnchors(lines, glyph) {
  const systems = /* @__PURE__ */ new Map();
  for (const line of lines) {
    const key = line.system ?? line.index;
    const group = systems.get(key) ?? [];
    group.push(line);
    systems.set(key, group);
  }
  for (const group of systems.values()) {
    const anchors = /* @__PURE__ */ new Map();
    const spans = [];
    const put = (tick, x, priority) => {
      const old = anchors.get(tick);
      if (!old || priority > old.priority) anchors.set(tick, { x, priority });
    };
    for (const line of group) {
      positionDashes(line.items, glyph);
      let tick = 0;
      for (const item of line.items) {
        if (item.kind === "barline") {
          put(tick, item.x + item.w / 2, 0);
          continue;
        }
        if (item.kind !== "note" && item.kind !== "rest") continue;
        const x = item.x + (item.accW ?? 0) + (item.graceInk ?? 0);
        put(tick, x, 2);
        spans.push({ item, tick });
        for (let d = 0; d < (item.dashXs?.length ?? 0); d++) {
          put(tick + (d + 1) * TICKS_PER_BEAT, item.dashXs[d] - glyph.pad - glyph.nominalWidth / 2, 1);
        }
        tick += item.ticks ?? 0;
        put(tick, item.x + item.w, -1);
      }
    }
    const ordered = [...anchors].sort((a, b) => a[0] - b[0]);
    for (const { item, tick } of spans) {
      const end = tick + (item.ticks ?? 0);
      item.playXs = ordered.filter(([t]) => t >= tick && t <= end).map(([t, p]) => ({ fraction: (t - tick) / Math.max(1, end - tick), x: p.x }));
    }
  }
}

// src/v2/notationFont.ts
var NOTATION_TITLE_FONT_SIZE = 28;
function notationDigitWidth(fontSize = 21) {
  return fontSize * 1139 / 2048;
}
function notationDigitInkHeight(fontSize = 21) {
  return fontSize * 1450 / 2048;
}
var cachedTextInkRatio = 0.88875;
function notationLyricFontSize(noteSize = 21) {
  return notationDigitInkHeight(noteSize) * 1.024 / cachedTextInkRatio;
}
function notationHeaderInfoSize(noteSize = 21) {
  return Math.min(notationLyricFontSize(noteSize) * 0.7, 13);
}
function notationHeaderRowHeight(noteSize = 21) {
  return Math.max(18, Math.ceil(notationHeaderInfoSize(noteSize) * 1.35));
}

// src/v2/ensembleLayout.ts
function layoutEnsemble(score2, opts, layoutSingle) {
  const all = scoreParts(score2);
  const visible = all.filter((p) => !p.hidden);
  const parts = visible.length ? visible : all;
  const singles = parts.map((p) => ({ ...partScore(score2, p.id), cues: void 0 }));
  const spacing = opts.letterSpacing ?? score2.meta.letterSpacing ?? DEFAULT_LETTER_SPACING;
  const gap = letterGapOf(spacing);
  const probeOpts = { ...opts, contentWidth: 1e9, showTitle: false, justify: false };
  const measured = singles.map((s) => layoutSingle(s, probeOpts));
  const k = measured[0].glyph.fontSize / 21;
  const beatPx = TICKS_PER_BEAT * (opts.unit ?? PX_PER_BEAT_DEFAULT / TICKS_PER_BEAT);
  const gapPx = gap * gapScaleOf(beatPx);
  const cell = measured[0].glyph.nominalWidth + gapPx;
  const inkPad = Math.min(3 * k, gapPx);
  const hasCue = !opts.lineHeight && (score2.cues ?? []).some((c) => c.events?.length);
  const cueRowH = hasCue ? layoutSingle({ ...singles[0], cues: score2.cues }, probeOpts).lineHeight : 0;
  const rowH = opts.lineHeight ?? Math.max(...measured.map((s) => s.lineHeight), cueRowH);
  const half = rowH / 2;
  const rowAbove = measured.map((m) => Math.max(half, ...m.lines.map((ln) => ln.above ?? half)));
  const rowBelow = measured.map((m) => Math.max(half, ...m.lines.map((ln) => (ln.height ?? m.lineHeight) - (ln.above ?? half))));
  const bandH = rowAbove.map((a, pi) => Math.max(rowH, a + rowBelow[pi]));
  const left = (opts.padding ?? 40) + Math.min(112, Math.max(52, ...parts.map((p) => [...p.name].length * 12))) * k;
  const right = opts.contentWidth - (opts.padding ?? 40);
  const available = Math.max(160, right - left);
  const tables = singles.map((s) => partMeasures(s.events));
  const count = Math.max(1, ...tables.map((ms) => ms.length));
  const entries = measured.map((layout, pi) => {
    const byId = new Map(layout.lines.flatMap((line) => line.items).map((it) => [it.eventId, it]));
    return tables[pi].flatMap((m, mi) => {
      let tick = 0;
      return singles[pi].events.slice(m.from, m.to).flatMap((e) => {
        const item = byId.get(e.id);
        const at = tick;
        if ("ticks" in e) tick += e.ticks;
        return item ? [{ item, tick: at, measure: mi, lead: (item.accW ?? 0) + (item.graceInk ?? 0) }] : [];
      });
    });
  });
  const local = /* @__PURE__ */ new Map();
  const widths = [];
  const densities = [];
  const closingWidths = [];
  for (let mi = 0; mi < count; mi++) {
    const current = entries.flat().filter((e) => e.measure === mi);
    const end = Math.max(0, ...tables.map((ms) => ms[mi]?.ticks ?? 0));
    const dashTicks = current.flatMap((e) => Array.from({ length: e.item.dashes ?? 0 }, (_, i) => e.tick + (i + 1) * TICKS_PER_BEAT));
    const ticks = [.../* @__PURE__ */ new Set([0, end, ...dashTicks, ...current.filter((e) => e.item.kind !== "barline").map((e) => e.tick)])].sort((a, b) => a - b);
    const onsets = /* @__PURE__ */ new Map();
    const leads = /* @__PURE__ */ new Map();
    const inkAt = /* @__PURE__ */ new Map();
    let x = 0;
    for (let ti = 0; ti < ticks.length; ti++) {
      const tick = ticks[ti];
      const here = current.filter((e) => e.tick === tick && e.item.kind !== "barline");
      const pre = Math.max(0, ...parts.map((p, pi) => entries[pi].filter((e) => e.measure === mi && e.tick === tick && e.item.kind !== "note" && e.item.kind !== "rest" && e.item.kind !== "barline").reduce((sum, e) => sum + e.item.w, 0)));
      const opening = tick === 0 ? Math.max(0, ...current.filter((e) => e.tick === 0 && e.item.kind === "barline").map((e) => e.item.w)) : 0;
      const lead = Math.max(0, ...here.map((e) => e.lead));
      onsets.set(tick, x + pre + opening + lead);
      leads.set(tick, lead);
      const step = ticks[ti + 1] === void 0 ? 0 : ticks[ti + 1] - tick;
      const ink = Math.max(0, ...here.filter((e) => e.item.kind === "note" || e.item.kind === "rest").map((e) => {
        const item = e.item;
        const lyric = Math.max(0, ...(item.lyrics ?? []).map((word) => Array.from(word).length * notationLyricFontSize(measured[0].glyph.fontSize)));
        return Math.max(measured[0].glyph.nominalWidth + inkPad + (item.dot ? 7 * k : 0), lyric + 3 * k) + (opts.staffPitchMode ? lead : e.lead) + (item.staffAfterInk ?? (item.graceAfter?.length ?? 0) * measured[0].glyph.graceW);
      }));
      inkAt.set(tick, ink);
      const beatW = step > 0 ? cell * Math.max(1, Math.sqrt(step / TICKS_PER_BEAT)) : 0;
      x += pre + opening + Math.max(ink, beatW);
    }
    const barW = Math.max(20 * k, ...current.filter((e) => e.item.kind === "barline" && e.tick > 0).map((e) => e.item.w));
    const close = Math.max(x, 60 * k - barW);
    const preUsed = /* @__PURE__ */ new Map();
    for (const e of current) {
      const it = e.item;
      if (it.kind === "barline") local.set(it.eventId, { x: e.tick === 0 ? 0 : close, w: barW });
      else if (it.kind === "note" || it.kind === "rest") {
        const start = onsets.get(e.tick) - e.lead;
        const until = e.tick + (it.ticks ?? 0);
        const endX = onsets.get(until) ?? close;
        const dashXs = Array.from({ length: it.dashes ?? 0 }, (_, i) => onsets.get(e.tick + (i + 1) * TICKS_PER_BEAT) + measured[0].glyph.pad + measured[0].glyph.nominalWidth / 2);
        const minW = inkAt.get(e.tick) ?? 26 * k + e.lead;
        local.set(it.eventId, { x: start, w: Math.max(minW, endX - start - 3 * k), ...dashXs.length ? { dashXs } : {} });
      } else {
        const pi = entries.findIndex((list) => list.includes(e));
        const key = `${pi}:${e.tick}`;
        const used = preUsed.get(key) ?? 0;
        const preWidth = entries[pi].filter((a) => a.measure === mi && a.tick === e.tick && a.item.kind !== "note" && a.item.kind !== "rest" && a.item.kind !== "barline").reduce((sum, a) => sum + a.item.w, 0);
        local.set(it.eventId, { x: onsets.get(e.tick) - (leads.get(e.tick) ?? 0) - preWidth + used, w: it.w });
        preUsed.set(key, used + it.w);
      }
    }
    widths.push(Math.max(60 * k, close + barW));
    closingWidths.push(barW);
    densities.push(Math.pow(Math.max(1, ...entries.map((list) => list.filter((e) => e.measure === mi && (e.item.kind === "note" || e.item.kind === "rest")).length)), 1.5));
  }
  const systemOf = [];
  const offsetOf = [];
  const fittedOf = [];
  const systemLead = [0];
  const systemMeter = [];
  const units = widths.map((ideal, mi) => {
    const previous = mi > 0 ? singles[0].events[tables[0][mi - 1]?.to - 1] : void 0;
    const tail = singles[0].events[tables[0][mi]?.to - 1];
    return {
      ideal,
      min: ideal,
      weight: densities[mi],
      lead: previous?.kind === "barline" && previous.beatAfter ? METER_LEAD * k : 0,
      forced: tail?.kind === "barline" && !!tail.breakAfter
    };
  });
  let naturalMax = 0;
  {
    let acc = 0;
    let leadAcc = 0;
    for (let mi = 0; mi < units.length; mi++) {
      acc += widths[mi];
      leadAcc += units[mi].lead ?? 0;
      if (units[mi].forced || mi === units.length - 1) {
        naturalMax = Math.max(naturalMax, left + leadAcc + acc + (opts.padding ?? 40));
        acc = 0;
        leadAcc = 0;
      }
    }
  }
  const starts = balancedBreaks(units, available);
  const scales = [];
  for (let si = 0; si < starts.length; si++) {
    const from = starts[si];
    const to = starts[si + 1] ?? count;
    const previous = from > 0 ? singles[0].events[tables[0][from - 1]?.to - 1] : void 0;
    systemLead[si] = units[from].lead;
    systemMeter[si] = previous?.kind === "barline" ? previous.beatAfter ?? "" : "";
    const budget = available - systemLead[si] + (closingWidths[to - 1] - 20 * k) / 2;
    const isLastRow = si + 1 === starts.length;
    const fullRow = !isLastRow && opts.justify !== false && opts.justifyMax === void 0;
    const fitted = fitSpacing(units.slice(from, to), budget, true, fullRow ? Number.POSITIVE_INFINITY : opts.justifyMax);
    let offset = 0;
    for (let mi = from; mi < to; mi++) {
      systemOf[mi] = si;
      offsetOf[mi] = offset;
      const want = fitted[mi - from];
      fittedOf[mi] = want;
      scales[mi] = Math.max(
        0.1,
        (want - closingWidths[mi]) / Math.max(1, widths[mi] - closingWidths[mi])
      );
      offset += fitted[mi - from];
    }
  }
  const system = starts.length - 1;
  const positions = /* @__PURE__ */ new Map();
  for (const list of entries) for (const e of list) {
    const p = local.get(e.item.eventId);
    const offset = left + (systemLead[systemOf[e.measure]] ?? 0) + offsetOf[e.measure];
    const scale = scales[e.measure];
    const lead = e.item.kind === "note" || e.item.kind === "rest" ? e.lead : 0;
    const isBar = e.item.kind === "barline" && e.tick > 0;
    const isTimed2 = e.item.kind === "note" || e.item.kind === "rest";
    positions.set(e.item.eventId, {
      x: isBar ? offset + (fittedOf[e.measure] ?? p.x + p.w) - p.w : offset + (p.x + lead) * scale - lead,
      // 只有音符/休止格跟着均分伸缩；力度、括号、房号这类记号只是跟着 onset
      // 挪位置，占位与字形宽度保持自然宽，不能一起被放大到整小节那么宽。
      w: isBar || !isTimed2 ? p.w : p.w * scale,
      line: systemOf[e.measure],
      ...p.dashXs ? { dashXs: p.dashXs.map((x) => offset + x * scale) } : {}
    });
  }
  const placed = singles.map((s, pi) => layoutSingle(
    // 首声部排版还负责整谱的标题块：标题高度里有一条「上方留白」分支
    // （upNeed>30 时多 12px），带小字谱的单声部版式会走它。这里显式把 cues
    // 传回去只为标题同高；它自己算的 cue 坐标仍在下面重算并显式覆盖。
    pi === 0 && score2.cues?.length ? { ...s, cues: score2.cues } : s,
    { ...opts, lineHeight: rowH, positions, showTitle: pi === 0 && opts.showTitle !== false }
  ));
  const title = placed[0].title;
  const startY = 20 + (title?.height ?? 0);
  const systemH = bandH.reduce((sum, h) => sum + h, 0) + 24 * k;
  const lines = [];
  const hitIndex = [];
  const systems = [];
  for (let si = 0; si <= system; si++) {
    const from = lines.length;
    let bandTop = startY + si * systemH;
    for (let pi = 0; pi < parts.length; pi++) {
      const source = placed[pi].lines.find((line2) => line2.items.some((it) => positions.get(it.eventId)?.line === si));
      const y = bandTop + rowAbove[pi];
      const lead = systemLead[si] ?? 0;
      const leadingMeter = lead > 0 ? { meter: systemMeter[si] ?? "", x: left + lead * 0.45 } : void 0;
      const meterMoved = !!systemMeter[si + 1];
      const line = source ? {
        ...source,
        index: lines.length,
        y,
        partId: parts[pi].id,
        partName: parts[pi].name,
        system: si,
        leadingMeter,
        meterMoved,
        // 显式写行带：播放底色整行高、小字谱锚定、band 断言都以它为准
        above: rowAbove[pi],
        height: bandH[pi]
        // 跳房子括线**每个声部都画**（用户 2026-11-11 定，推翻 2026-11-06 的
        // 「只画第一行」）：withConductor 已把 volta 同步给所有声部，各声部的
        // 单声部排版各算各的括线，纵向贴各自谱行上方
      } : {
        index: lines.length,
        y,
        items: [],
        beams: [],
        arcs: [],
        badges: [],
        tuplets: [],
        voltas: [],
        partId: parts[pi].id,
        partName: parts[pi].name,
        system: si,
        leadingMeter,
        meterMoved,
        above: rowAbove[pi],
        height: bandH[pi]
      };
      lines.push(line);
      if (source) {
        const ids = new Set(source.items.map((it) => it.eventId));
        hitIndex.push(...placed[pi].hitIndex.filter((b) => ids.has(b.eventId)).map((b) => ({ ...b, y: b.y + y - source.y })));
      }
      bandTop += bandH[pi];
    }
    systems.push({ from, to: lines.length, top: startY + si * systemH, bottom: bandTop, bracketX: left - 14 * k });
  }
  addPlaybackAnchors(lines, measured[0].glyph);
  const cues = placeCueStaves(score2, { lines, lineHeight: rowH, unit: opts.unit ?? PX_PER_BEAT_DEFAULT / TICKS_PER_BEAT, fontSize: measured[0].glyph.fontSize });
  return { ...placed[0], lines, hitIndex, systems, width: Math.max(opts.contentWidth, left + Math.max(...widths) + (opts.padding ?? 40)), height: startY + (system + 1) * systemH + 24, naturalWidth: naturalMax, cues: cues.length ? cues : void 0 };
}

// src/v2/lyricLines.ts
function lyricTextWidth(text2, fontSize) {
  return Array.from(text2).reduce((sum, ch) => sum + (/[^\x00-\xff]|[MWmw@%]/.test(ch) ? 1 : /[A-Z]/.test(ch) ? 0.8 : 0.65) * fontSize, 0);
}
function lyricPunctuation(text2) {
  const prefix = /^["'“‘「『（(【《〈\[]+/.exec(text2)?.[0] ?? "";
  const rest = text2.slice(prefix.length);
  const suffix = /["'，。！？、；：,.!?;:…—”’」』）)】》〉\]]+$/.exec(rest)?.[0] ?? "";
  const body = rest.slice(0, rest.length - suffix.length);
  return body ? { prefix, body, suffix } : { prefix: "", body: text2, suffix: "" };
}
function lyricTextOffset(text2, size) {
  const { prefix, suffix } = lyricPunctuation(text2);
  return (lyricTextWidth(suffix, size) - lyricTextWidth(prefix, size)) / 2;
}
function projectLyricLines(events, rows, fontSize) {
  const result = rows.map(() => []);
  const positions = new Map(rows.flatMap((row, ri) => row.notes.map((n) => [n.id, { ...n, row: ri }])));
  const verses = Math.max(0, ...events.map((e) => e.kind === "note" ? e.lyricLinks?.length ?? 0 : 0));
  const connect = (a, b, verse, kind, fromWord) => {
    const start = a.x + (a.offsets?.[verse] ?? 0) + (fromWord ? (a.widths[verse] ?? 0) * (a.leftAligned ? 1 : 0.5) + 0.18 * fontSize : a.leftAligned ? 0.5 * fontSize : 0);
    const end = b.x + (b.offsets?.[verse] ?? 0) + (kind === "extend" ? (b.leftAligned ? 0.85 : 0.35) * fontSize : -(b.leftAligned ? 0 : (b.widths[verse] ?? 0) / 2) - 0.18 * fontSize);
    for (let row = a.row; row <= b.row; row++) {
      const x0 = row === a.row ? start : rows[row].left;
      const x1 = row === b.row ? end : rows[row].right;
      if (x1 > x0) result[row].push({ x0, x1, verse, kind });
    }
  };
  for (let verse = 0; verse < verses; verse++) {
    let previous = null;
    let hyphen = null;
    for (const event of events) {
      if (event.kind === "rest") {
        previous = null;
        hyphen = null;
      }
      if (event.kind !== "note") continue;
      const at = positions.get(event.id);
      if (!at) {
        previous = null;
        hyphen = null;
        continue;
      }
      const word = event.lyrics?.[verse] ?? "";
      const link = event.lyricLinks?.[verse];
      if (word) {
        if (hyphen) connect(hyphen, at, verse, "hyphen", true);
        hyphen = link === "hyphen" ? at : null;
        previous = { at, word: true };
      } else if (link === "extend" && previous) {
        connect(previous.at, at, verse, "extend", previous.word);
        previous = { at, word: false };
        hyphen = null;
      } else previous = null;
    }
  }
  return result;
}

// src/v2/layout.ts
var PENCIL_SIZE = 18;
function estimateWidth(text2, fontPx) {
  let w = 0;
  for (const ch of text2) w += (ch.codePointAt(0) ?? 0) > 11904 ? fontPx : fontPx * 0.55;
  return w;
}
var MIN_ROW_BAND = 8;
var BASE_INK_HEIGHT = notationDigitInkHeight(21);
var GLYPH = {
  pad: 5,
  after: 5,
  nominalWidth: notationDigitWidth(21),
  dotR: BASE_INK_HEIGHT * 0.115,
  dotGap: 7,
  dashW: BASE_INK_HEIGHT * 0.667,
  dashLine: BASE_INK_HEIGHT * 0.142,
  dashGap: 15,
  graceW: 13,
  graceGap: 3,
  glyphRight: 22,
  accW: 9,
  octaveStep: BASE_INK_HEIGHT * 0.35,
  octaveBase: BASE_INK_HEIGHT * 0.813,
  octaveClear: 5,
  beamLine: BASE_INK_HEIGHT * 0.07,
  beamTop: BASE_INK_HEIGHT * 0.74,
  beamStep: BASE_INK_HEIGHT * 0.2,
  barHalf: BASE_INK_HEIGHT * 1.05,
  barLine: BASE_INK_HEIGHT * 0.081,
  arcBase: 24,
  arcTieBase: 19,
  selHalfH: 12,
  caretHalf: 16,
  markTop: 44,
  tupletDrop: 27,
  markBottom: 34,
  lineHeight: 86,
  caretTail: 14,
  fontSize: 21
};
var CUE_UP_NEED = 52;
function deriveGlyph(fontSize) {
  const k = Math.min(56, Math.max(12, fontSize)) / 21;
  const s = (v) => v * k;
  return {
    pad: s(GLYPH.pad),
    after: s(GLYPH.after),
    nominalWidth: s(GLYPH.nominalWidth),
    dotR: s(GLYPH.dotR),
    dotGap: s(GLYPH.dotGap),
    dashW: s(GLYPH.dashW),
    dashLine: s(GLYPH.dashLine),
    dashGap: s(GLYPH.dashGap),
    graceW: s(GLYPH.graceW),
    graceGap: s(GLYPH.graceGap),
    glyphRight: s(GLYPH.glyphRight),
    accW: s(GLYPH.accW),
    octaveStep: s(GLYPH.octaveStep),
    octaveBase: s(GLYPH.octaveBase),
    octaveClear: s(GLYPH.octaveClear),
    beamLine: s(GLYPH.beamLine),
    beamTop: s(GLYPH.beamTop),
    beamStep: s(GLYPH.beamStep),
    barHalf: s(GLYPH.barHalf),
    barLine: s(GLYPH.barLine),
    arcBase: s(GLYPH.arcBase),
    arcTieBase: s(GLYPH.arcTieBase),
    selHalfH: s(GLYPH.selHalfH),
    caretHalf: s(GLYPH.caretHalf),
    markTop: s(GLYPH.markTop),
    tupletDrop: s(GLYPH.tupletDrop),
    markBottom: s(GLYPH.markBottom),
    lineHeight: s(GLYPH.lineHeight),
    caretTail: s(GLYPH.caretTail),
    fontSize
  };
}
function inkExtent(glyphWidth, dot, dashes, g = GLYPH) {
  const dots = dot > 0 ? (dot - 1) * g.dotGap + g.dotR : 0;
  const dash = dashes > 0 ? (dashes - 1) * g.dashGap + g.dashW : 0;
  return {
    from: g.pad,
    to: g.pad + glyphWidth + g.after + Math.max(dots, dash)
  };
}
function clusterSpan(it, glyphWidth = GLYPH.nominalWidth, g = GLYPH) {
  const ink = inkExtent(glyphWidth, it.dot ?? 0, it.dashes ?? 0, g);
  const shift = (it.accW ?? 0) + (it.graceInk ?? 0);
  const x = it.x + ink.from + shift;
  const right = it.dashXs?.length ? it.dashXs[it.dashXs.length - 1] + g.dashW / 2 : it.x + ink.to + shift;
  return { x, w: Math.max(it.x + ink.to + shift, right) - x };
}
function isBarrier(ev) {
  return ev.kind === "barline";
}
function beatOptionsOf(beat) {
  return meterBeatOptions(beat).map((b) => Math.round(b * TICKS_PER_BEAT));
}
function barlineWidthOf(bar, k, gapDelta) {
  const base = bar.style === "final" ? 26 : bar.repeat === "both" ? 32 : bar.style === "double" || bar.repeat ? 24 : 20;
  const extra = bar.beatAfter ? 30 : 0;
  return Math.max((base * 0.4 + extra) * k, (base + extra) * k + Math.max(0, gapDelta));
}
function dashCountOf(ticks, dot) {
  const factor = dot === 0 ? 1 : dot === 1 ? 1.5 : 1.75;
  let base = ticks / factor;
  if (!Number.isInteger(base)) return 0;
  let dashes = 0;
  while (base > TICKS_PER_BEAT) {
    base -= TICKS_PER_BEAT;
    dashes += 1;
  }
  return dashes;
}
var METER_LEAD = 30;
function layoutScore(score2, opts) {
  if (score2.parts?.length) return layoutEnsemble(score2, opts, layoutScore);
  const unit = opts.unit ?? PX_PER_BEAT_DEFAULT / TICKS_PER_BEAT;
  const fontSize = opts.fontSize ?? score2.meta.fontSize ?? DEFAULT_FONT_SIZE;
  const glyph = deriveGlyph(fontSize);
  const k = glyph.fontSize / 21;
  const lyricFont = notationLyricFontSize(fontSize);
  const lyricStep = notationDigitInkHeight(fontSize) * 1.68;
  const spacing = opts.letterSpacing ?? score2.meta.letterSpacing ?? DEFAULT_LETTER_SPACING;
  const gap = letterGapOf(spacing);
  const gapDelta = gap - letterGapOf(0);
  const cell = glyph.nominalWidth + gap * gapScaleOf(TICKS_PER_BEAT * unit);
  const verses = Math.max(score2.part?.lyricNames?.length ?? 0, 0, ...score2.events.map((e) => e.kind === "note" ? Math.max(e.lyrics?.length ?? 0, e.lyricLinks?.length ?? 0) : 0));
  const notes = score2.events.filter((e) => e.kind === "note");
  const hasMarkAbove = notes.some(
    (e) => (e.ties?.length ?? 0) > 0 || e.fermata || e.tongue || (e.techniques?.length ?? 0) > 0 || (e.mark?.length ?? 0) > 0 || (e.ornaments?.length ?? 0) > 0 || (e.articulations?.length ?? 0) > 0 || (e.graceBefore?.length ?? 0) > 0 || (e.graceAfter?.length ?? 0) > 0
  );
  const hasVolta = score2.events.some((e) => e.kind === "barline" && (e.volta?.length ?? 0) > 0);
  const hasTuplet = score2.groups.some((g) => g.tuplet);
  const hasOctava = notes.some((e) => e.octava);
  const hasDynamic = notes.some((e) => e.dynamic);
  const hasHairpin = notes.some((e) => e.hairpin || e.hairpinTo);
  const hasHighDots = notes.some((e) => e.octave > 0);
  const hasLowDots = notes.some((e) => e.octave < 0);
  const hasCue = (score2.cues ?? []).some((c) => c.events?.length);
  const plainLyricOffset = notationDigitInkHeight(fontSize) * 2.343;
  const lyricAnchor = hasHairpin ? 74 : hasDynamic ? 54 : plainLyricOffset / k;
  const upNeed = Math.max(24, hasHighDots ? 24 : 21, hasMarkAbove ? 38 : 0, hasTuplet ? 30 : 0, hasVolta ? 37 : 0, hasOctava ? 50 : 0, hasCue ? CUE_UP_NEED : 0);
  const downNeed = Math.max(
    hasLowDots ? 26 : 21,
    hasDynamic ? 40 : 0,
    hasHairpin ? 56 : 0,
    verses > 0 ? lyricAnchor + ((verses - 1) * lyricStep + lyricFont * 0.6) / k : 0
  );
  const lineGap = opts.lineGap ?? score2.meta.lineGap ?? 0;
  const lineHeight = opts.lineHeight ?? Math.max(MIN_ROW_BAND * k, opts.staffPitchMode ? glyph.lineHeight + (hasHairpin ? 24 * k : 0) + (hasOctava ? 16 * k : 0) + lineGap * k : (2 * Math.max(upNeed, downNeed) + 8 + lineGap) * k);
  const padTop = 20;
  const padBottom = 24;
  const padding = opts.padding ?? 40;
  const maxX = Math.max(opts.fitWidth ? 1 : 240, opts.contentWidth - padding - (opts.rightPadding ?? padding));
  const meta = score2.meta;
  const title = opts.showTitle === false ? null : (() => {
    const colBaseY = padTop + 16;
    const y = colBaseY + NOTATION_TITLE_FONT_SIZE;
    const subY = y + notationDigitInkHeight(fontSize) * 3.714;
    const colSubY = colBaseY + notationDigitInkHeight(fontSize) * 3.714;
    const colY = colSubY - 6;
    const rowH = notationHeaderRowHeight(fontSize);
    const tempoY = colSubY + notationDigitInkHeight(fontSize) * 1.9 + (fontSize - notationHeaderInfoSize(fontSize));
    const rightLines = (meta.notes ?? []).slice(0, 4);
    return {
      title: meta.title,
      sub: meta.sub ?? "",
      key: meta.key,
      beat: meta.beat,
      tempo: `\u2669=${meta.bpm}`,
      rightLines,
      y,
      subY,
      colY,
      rowH,
      tempoY,
      // 左右两列对齐谱面音符的实际边缘：谱行从 padding 起画、
      // 行尾锚点在 contentWidth - padding（见下方 maxX / barX 的算法），
      // 谱头贴 0 / contentWidth 就会悬在音符外面
      leftX: padding,
      rightX: opts.contentWidth - (opts.rightPadding ?? padding),
      centerX: opts.contentWidth / 2,
      edit: {
        // NOTATION_TITLE_FONT_SIZE = 标题字号；+20 给图标留出与歌名的间距，别贴着字
        cx: opts.contentWidth / 2 + estimateWidth(meta.title, NOTATION_TITLE_FONT_SIZE) / 2 + 20,
        cy: y,
        size: PENCIL_SIZE
      },
      // 谱头总高：三区谁伸得更低取谁（标题区已单独下移，必须算进来），
      // 底边留净空——首行有标记/8va 时留 20（墨迹上探到中线上方 ~54px，别压住），
      // 干净的首行只留 8px 贴紧
      height: Math.max(
        subY + 6,
        tempoY + 6,
        rightLines.length > 0 ? colY + 4 + (rightLines.length - 1) * rowH + 6 : 0
      ) + (upNeed > 30 ? 20 : 8)
    };
  })();
  const titleHeight = title ? title.height : 0;
  const byId = new Map(score2.events.map((e) => [e.id, e]));
  const groupById = new Map(score2.groups.map((g) => [g.id, g]));
  const groupOfEvent = /* @__PURE__ */ new Map();
  for (const g of score2.groups) {
    for (const id of g.memberIds) groupOfEvent.set(id, g.id);
  }
  const slurNextByG = /* @__PURE__ */ new Map();
  const slurCrossedBars = /* @__PURE__ */ new Set();
  {
    const idxOf = new Map(score2.events.map((e, i) => [e.id, i]));
    for (const ev of score2.events) {
      if (ev.kind !== "note") continue;
      for (const t of ev.ties ?? []) {
        if (t.kind !== "slur") continue;
        const g = t.g ?? "";
        let next = slurNextByG.get(g);
        if (!next) {
          next = /* @__PURE__ */ new Map();
          slurNextByG.set(g, next);
        }
        next.set(ev.id, t.to);
        const a = idxOf.get(ev.id);
        const b = idxOf.get(t.to);
        if (a === void 0 || b === void 0) continue;
        for (let i = a + 1; i < b; i += 1) {
          if (score2.events[i].kind === "barline") slurCrossedBars.add(i);
        }
      }
    }
  }
  const slurChains = [];
  for (const next of slurNextByG.values()) {
    const isTarget = new Set(next.values());
    for (const head of next.keys()) {
      if (isTarget.has(head)) continue;
      const chain = [];
      const seen = /* @__PURE__ */ new Set();
      let cur = head;
      while (cur !== void 0 && !seen.has(cur)) {
        chain.push(cur);
        seen.add(cur);
        cur = next.get(cur);
      }
      if (chain.length >= 2) slurChains.push(chain);
    }
  }
  const staffInk = opts.staffPitchMode ? measureStaffInk(score2, glyph, opts.staffPitchMode) : void 0;
  const graceWidthOf = (ev) => {
    if (ev.kind !== "note") return 0;
    const ink = staffInk?.get(ev.id);
    return ink ? ink.before + ink.after : ((ev.graceBefore?.length ?? 0) + (ev.graceAfter?.length ?? 0)) * glyph.graceW;
  };
  const accWidthOf = (ev) => ev.kind === "note" ? (staffInk?.get(ev.id)?.accW ?? (ev.accidental ? glyph.accW * (ev.accidental === "x" || ev.accidental === "bb" ? 1.7 : 1) : 0)) + (ev.keyChange ? opts.fitWidth ? Math.min(opts.staffKeySpace ?? 0, maxX * 0.35) : opts.staffKeySpace ?? 0 : 0) : 0;
  const arpWidthOf = (ev) => ev.kind === "note" && ev.arpeggio ? 9 * k : 0;
  const nextEvent = new Map(score2.events.map((ev, i) => [ev.id, score2.events[i + 1]]));
  const groupContinues = (ev, next) => {
    const gid = groupOfEvent.get(ev.id);
    return !!gid && !!next && groupOfEvent.get(next.id) === gid;
  };
  const widths = score2.events.map((ev, index) => {
    let w = 0;
    let min = 0;
    if (ev.kind === "note" || ev.kind === "rest") {
      const note = ev.kind === "note" ? ev : void 0;
      const dashes = dashCountOf(ev.ticks, ev.dot ?? 0);
      const dots = ev.dot ? 5 * k + (ev.dot - 1) * glyph.dotGap + glyph.dotR : 0;
      const extension = dashes ? 5 * k + dashes * (glyph.dashW + 3 * k) : 0;
      const next = score2.events[index + 1];
      const lyric = Math.max(0, ...(note?.lyrics ?? []).map((word, verse) => {
        const right = lyricTextWidth(word, lyricFont) / 2 + lyricTextOffset(word, lyricFont);
        const following = next?.kind === "note" ? next.lyrics?.[verse] ?? "" : "";
        const left = following ? lyricTextWidth(following, lyricFont) / 2 - lyricTextOffset(following, lyricFont) : lyricFont / 2;
        return Math.max(lyricTextWidth(word, lyricFont), right + left);
      }));
      const mark = note?.mark ? Array.from(note.mark).length * 11 * k : 0;
      const pad = Math.min(3 * k, cell - glyph.nominalWidth);
      min = Math.max(glyph.nominalWidth + Math.max(dots, extension) + pad, lyric + 0.35 * k, mark + 3 * k) + accWidthOf(ev) + arpWidthOf(ev) + graceWidthOf(ev) + (!staffInk && note?.graceBefore?.length ? glyph.graceGap : 0);
      w = Math.max(
        min,
        (ev.ticks < TICKS_PER_BEAT && !opts.staffPitchMode ? glyph.nominalWidth + (cell - glyph.nominalWidth) * (groupContinues(ev, next) ? 0.8 : 1.2) : cell * Math.max(1, Math.sqrt(ev.ticks / TICKS_PER_BEAT)) + (!opts.staffPitchMode && dashes ? 15 * k : 0)) + accWidthOf(ev) + arpWidthOf(ev) + graceWidthOf(ev)
      );
    } else if (isBarrier(ev)) w = barlineWidthOf(ev, k, gapDelta);
    else if (ev.kind === "directive") {
      w = Math.max(8 * k, (ev.type === "paren" ? 15 : 26) * k + gapDelta);
    } else if (ev.kind === "jump") w = Math.max(16 * k, 26 * k + gapDelta);
    return { ev, w: opts.positions?.get(ev.id)?.w ?? w, min: min || w };
  });
  const denseEndings = /* @__PURE__ */ new Set();
  const paperCanTighten = score2.events.some((e) => e.kind === "barline" && !!e.breakAfter);
  const measureUnit = (from, to) => {
    const slice = widths.slice(from, to);
    const ideal = slice.reduce((sum, it) => sum + it.w, 0);
    const notes2 = slice.filter((it) => it.ev.kind === "note" || it.ev.kind === "rest").length;
    const previous = score2.events[from - 1];
    const tail = score2.events[to - 1];
    return {
      // 显式纸面换行可在字形安全宽度内温和收紧（最多6%），避免略超宽就拆开整句。
      // 窄屏阅读沿用完整安全范围；字形自身与歌词标点不缩放。
      ideal,
      min: opts.fitWidth || paperCanTighten ? Math.max(slice.reduce((sum, it) => sum + it.min, 0), opts.fitWidth ? 0 : ideal * 0.94) : ideal,
      weight: Math.sqrt(Math.max(1, notes2)),
      lead: previous?.kind === "barline" && previous.beatAfter ? METER_LEAD * k : 0,
      forced: !opts.fitWidth && tail?.kind === "barline" && !!tail.breakAfter,
      penalty: tail?.kind === "barline" ? (slurCrossedBars.has(to - 1) ? 2 : 0) + (denseEndings.has(to) ? 1.5 : 0) : opts.fitWidth ? 0.1 : 0
    };
  };
  const measureCuts = [0];
  for (let i = 0; i < widths.length; i++) {
    const ev = widths[i].ev;
    if (ev.kind !== "barline") continue;
    const cut = ev.breakAfter && !opts.fitWidth ? i + 1 : ev.repeat === "start" || ev.repeat === "both" || ev.volta ? i : i + 1;
    if (cut > measureCuts[measureCuts.length - 1]) measureCuts.push(cut);
  }
  if (measureCuts[measureCuts.length - 1] !== widths.length) measureCuts.push(widths.length);
  if (opts.fitWidth && !opts.positions) {
    const barCuts = [...measureCuts];
    for (let m = 0; m + 1 < barCuts.length; m++) {
      const from = barCuts[m], to = barCuts[m + 1];
      if (measureUnit(from, to).ideal <= maxX * 0.65) continue;
      denseEndings.add(to);
      for (let i = from; i + 1 < to; i++) {
        const ev = widths[i].ev, next = widths[i + 1].ev;
        if (ev.kind !== "note" && ev.kind !== "rest" || next.kind !== "note" && next.kind !== "rest") continue;
        const group = groupById.get(groupOfEvent.get(ev.id) ?? "");
        if (!group || group.memberIds[group.memberIds.length - 1] === ev.id) measureCuts.push(i + 1);
      }
    }
    measureCuts.sort((a, b) => a - b);
  }
  const flowUnits = measureCuts.slice(0, -1).map((from, i) => measureUnit(from, measureCuts[i + 1]));
  let starts = [0];
  let x = 0;
  let lastBar = -1;
  let lastBarAny = -1;
  let lastGroupEnd = -1;
  let start = 0;
  for (let i = 0; i < widths.length; i += 1) {
    x += widths[i].w;
    if (x > maxX) {
      const cut = [lastBar, lastBarAny, lastGroupEnd].find((c) => c > start) ?? (opts.fitWidth ? Math.max(start + 1, i) : i + 1);
      starts.push(cut);
      start = cut;
      x = 0;
      for (let j = start; j <= i; j += 1) x += widths[j].w;
      lastBar = -1;
      lastBarAny = -1;
      lastGroupEnd = -1;
    }
    const ev = widths[i].ev;
    if (ev.kind === "barline" && ev.breakAfter && !opts.fitWidth && i + 1 < widths.length) {
      if (starts[starts.length - 1] !== i + 1) starts.push(i + 1);
      start = i + 1;
      x = 0;
      lastBar = lastBarAny = lastGroupEnd = -1;
      continue;
    }
    if (isBarrier(ev)) {
      const bar = ev;
      if (!bar.volta) {
        const isRepeatStart = bar.repeat === "start";
        lastBarAny = isRepeatStart ? i : i + 1;
        if (!slurCrossedBars.has(i)) lastBar = isRepeatStart ? i : i + 1;
      }
    }
    if (ev.kind === "note" || ev.kind === "rest") {
      const gid = groupOfEvent.get(ev.id);
      const g = gid ? groupById.get(gid) : void 0;
      if (g && g.memberIds[g.memberIds.length - 1] === ev.id) lastGroupEnd = i + 1;
    }
  }
  if (!opts.positions && flowUnits.length && flowUnits.every((u) => u.min <= maxX - (u.lead ?? 0))) {
    starts = balancedBreaks(flowUnits, maxX, opts.fitWidth ? 8 : 45).map((i) => measureCuts[i]);
  }
  if (opts.positions) {
    starts = [0];
    for (let i = 1; i < widths.length; i++) {
      if (opts.positions.get(widths[i].ev.id)?.line !== opts.positions.get(widths[i - 1].ev.id)?.line) starts.push(i);
    }
  }
  const lines = [];
  const hitIndex = [];
  const voltaRunLast = /* @__PURE__ */ new Map();
  {
    let wall = -1;
    let nums = "";
    let last = -1;
    for (let i = 0; i < score2.events.length; i += 1) {
      const ev = score2.events[i];
      if (ev.kind !== "barline") continue;
      const n = ev.volta?.join(",") ?? "";
      if (n && n === nums) {
        last = i;
      } else {
        if (wall >= 0) voltaRunLast.set(wall, last);
        wall = n ? i : -1;
        nums = n;
        last = n ? i : -1;
      }
    }
    if (wall >= 0) voltaRunLast.set(wall, last);
  }
  const nextBarIdxOf = (i) => {
    for (let j = i + 1; j < score2.events.length; j += 1) {
      if (score2.events[j].kind === "barline") return j;
    }
    return -1;
  };
  const repeatPair = /* @__PURE__ */ new Map();
  {
    const stack = [];
    for (let i = 0; i < score2.events.length; i += 1) {
      const ev = score2.events[i];
      if (ev.kind !== "barline") continue;
      const r2 = ev.repeat;
      if (r2 === "start") stack.push(i);
      else if (r2 === "end") {
        const s = stack.pop();
        if (s !== void 0) repeatPair.set(s, i);
      }
    }
  }
  const houseJumps = (wallIdx, numbers) => {
    let seg;
    for (const [s, e] of repeatPair) {
      if (s <= wallIdx && wallIdx < e && (!seg || s > seg[0])) seg = [s, e];
    }
    if (!seg) return false;
    const times = score2.events[seg[1]].times ?? 2;
    return Math.min(...numbers) < times;
  };
  let anyTimed = false;
  let naturalMax = 0;
  const firstTimedIndex = score2.events.findIndex((e) => e.kind === "note" || e.kind === "rest");
  let lastTimedIndex = score2.events.length - 1;
  while (lastTimedIndex >= 0 && score2.events[lastTimedIndex].kind !== "note" && score2.events[lastTimedIndex].kind !== "rest") lastTimedIndex--;
  for (let li = 0; li < starts.length; li += 1) {
    const from = starts[li];
    const to = li + 1 < starts.length ? starts[li + 1] : widths.length;
    const y = padTop + titleHeight + li * lineHeight + lineHeight / 2;
    const prevLineEnd = from > 0 ? score2.events[from - 1] : void 0;
    const leadMeter = prevLineEnd && prevLineEnd.kind === "barline" ? prevLineEnd.beatAfter : void 0;
    const lead = leadMeter ? METER_LEAD * k : 0;
    const tailEv = to > 0 ? score2.events[to - 1] : void 0;
    const tailMeter = tailEv && tailEv.kind === "barline" ? tailEv.beatAfter : void 0;
    const meterMoved = !!tailMeter && li + 1 < starts.length;
    const items = [];
    let cx = padding + lead;
    let measureNo = 1;
    let seenTimed = false;
    for (let k2 = 0; k2 < from; k2 += 1) {
      const e = score2.events[k2];
      if (e.kind === "note" || e.kind === "rest") {
        seenTimed = true;
        continue;
      }
      if (e.kind === "barline" && seenTimed) measureNo += 1;
    }
    const cuts = [from, ...measureCuts.filter((c) => c > from && c < to), to];
    const units = cuts.slice(0, -1).map((a, i) => measureUnit(a, cuts[i + 1]));
    const natural = units.reduce((sum, u) => sum + u.ideal, 0);
    const lastBar2 = widths[to - 1];
    const edge = lastBar2?.ev.kind === "barline" && !opts.fitWidth ? lastBar2.w / 2 : 0;
    naturalMax = Math.max(naturalMax, 2 * padding + lead + natural - edge);
    const isLastRow = li + 1 === starts.length;
    const fullRow = !isLastRow && opts.justify !== false && opts.justifyMax === void 0;
    const fitted = fitSpacing(units, maxX - lead + edge, true, fullRow ? Number.POSITIVE_INFINITY : opts.justifyMax);
    const advances = /* @__PURE__ */ new Map();
    if (!opts.positions) units.forEach((u, ui) => {
      const members = widths.slice(cuts[ui], cuts[ui + 1]);
      const timed = members.filter((it) => it.ev.kind === "note" || it.ev.kind === "rest");
      const stretchWeight = (it) => !opts.staffPitchMode && groupContinues(it.ev, nextEvent.get(it.ev.id)) ? 0.3 : 1;
      const totalStretch = timed.reduce((sum, it) => sum + stretchWeight(it), 0);
      const slack = timed.reduce((sum, it) => sum + it.w - it.min, 0);
      const delta = fitted[ui] - u.ideal;
      members.forEach((it, index) => {
        const flexible = it.ev.kind === "note" || it.ev.kind === "rest";
        const share = delta >= 0 ? timed.length ? flexible ? stretchWeight(it) / totalStretch : 0 : index === members.length - 1 ? 1 : 0 : flexible ? (it.w - it.min) / Math.max(1e-9, slack) : 0;
        advances.set(cuts[ui] + index, it.w + delta * share);
      });
    });
    for (let i = from; i < to; i += 1) {
      const { ev } = widths[i];
      const w = advances.get(i) ?? widths[i].w;
      if (opts.positions) cx = opts.positions.get(ev.id)?.x ?? cx;
      if (ev.kind === "note" || ev.kind === "rest") {
        const item = {
          eventId: ev.id,
          kind: ev.kind,
          eventIndex: i,
          x: cx,
          w,
          ticks: ev.ticks,
          dashXs: opts.positions?.get(ev.id)?.dashXs
        };
        if (ev.kind === "rest" && ev.hidden) item.hidden = true;
        if (ev.kind === "rest" && ev.x) item.xnote = true;
        if (ev.gray) item.gray = true;
        if (ev.kind === "note") {
          const n = ev;
          item.degree = n.degree;
          item.octave = n.octave;
          if (n.accidental) {
            item.accidental = n.accidental;
          }
          if (accWidthOf(n)) item.accW = accWidthOf(n);
          const gid = groupOfEvent.get(n.id);
          const g = gid ? groupById.get(gid) : void 0;
          item.beams = g?.tuplet ? tupletBeamCount(g.totalTicks, g.tuplet) : beamCount(undotTicks(n.ticks, n.dot ?? 0));
          item.dot = n.dot ?? 0;
          item.dashes = dashCountOf(n.ticks, item.dot);
          if (n.tongue) item.tongue = n.tongue;
          if (n.fermata) item.fermata = true;
          if (n.keyChange) item.keyChange = n.keyChange;
          if (n.graceBefore?.length) {
            item.graceBefore = n.graceBefore;
            item.graceInk = staffInk?.get(n.id)?.before ?? n.graceBefore.length * glyph.graceW + glyph.graceGap;
          }
          if (n.graceAfter?.length) item.graceAfter = n.graceAfter;
          if (staffInk) item.staffAfterInk = staffInk.get(n.id)?.after ?? 0;
          if (n.articulations?.includes("staccato")) item.staccato = true;
          if (n.techniques?.length) item.techniques = n.techniques;
          if (n.mark) item.custom = n.mark;
          if (n.dynamic) item.dynamic = n.dynamic;
          if (n.hairpin && !n.hairpinTo) item.hairpin = n.hairpin;
          if (n.fingering) item.fingering = n.fingering;
          if (n.arpeggio) {
            item.arpeggio = true;
            item.arpW = arpWidthOf(n);
          }
          if (n.tremolo) item.tremolo = n.tremolo;
          if (n.trillEnd) item.trillEnd = true;
          if (n.octava) {
            item.octava = n.octava;
            item.octavaTo = n.octavaTo;
          }
          if (n.lyrics?.length) item.lyrics = n.lyrics;
        } else {
          const gid = groupOfEvent.get(ev.id);
          const g = gid ? groupById.get(gid) : void 0;
          item.beams = g?.tuplet ? tupletBeamCount(g.totalTicks, g.tuplet) : beamCount(undotTicks(ev.ticks, ev.dot ?? 0));
          item.dot = ev.dot ?? 0;
          item.dashes = dashCountOf(ev.ticks, item.dot);
          const rest = ev;
          if (rest.multibar) item.multibar = rest.multibar;
          if (rest.multibarCont) item.multibarCont = true;
          if (rest.repeatBar) item.repeatBar = true;
        }
        items.push(item);
        anyTimed = true;
      } else if (isBarrier(ev)) {
        const bar = ev;
        items.push({
          eventId: ev.id,
          kind: "barline",
          eventIndex: i,
          x: cx,
          w,
          final: bar.style === "final",
          double: bar.style === "double",
          // 小节号：这条线**结束**的是第几小节（与报错「第 N 小节」同口径）。
          // 谱面开头那根线是第 1 小节的左边界，不编号也不推进计数——否则所有
          // 小节号会偏一位（|: 开头的谱实测踩到）
          measure: anyTimed ? measureNo : void 0,
          ...bar.hidden ? { hidden: true } : {},
          ...bar.dashed ? { dashed: true } : {},
          ...bar.breath ? { breath: true } : {},
          ...bar.free ? { freeAfter: true } : {},
          ...bar.partial ? { partial: true } : {},
          ...bar.beatAfter ? { beatAfter: bar.beatAfter } : {},
          ...bar.bpmAfter !== void 0 ? { bpmAfter: bar.bpmAfter } : {},
          ...bar.patchAfter !== void 0 ? { patchAfter: bar.patchAfter } : {},
          ...bar.unisonAfter?.length ? { unisonAfter: bar.unisonAfter } : {},
          ...bar.splitAfter ? { splitAfter: true } : {},
          ...bar.breakAfter ? { breakAfter: bar.breakAfter } : {},
          ...bar.repeat ? { repeat: bar.repeat } : {},
          ...bar.repeat === "end" && bar.times ? { repeatTimes: bar.times } : {},
          ...bar.volta ? { volta: bar.volta, ...bar.voltaOpen ? { voltaOpen: true } : {} } : {}
        });
        if (anyTimed) measureNo += 1;
      } else if (ev.kind === "directive") {
        const value = ev.type === "text" ? `(${ev.value})` : ev.value;
        items.push({ eventId: ev.id, kind: "directive", eventIndex: i, x: cx, w, value });
      } else if (ev.kind === "jump") {
        items.push({ eventId: ev.id, kind: "jump", eventIndex: i, x: cx, w, mark: ev.mark });
      }
      cx += w;
    }
    const badges = [];
    {
      let acc = 0;
      let open = false;
      let measureStartIndex = -1;
      let barX = padding + lead;
      const startsNewMeasure = from === 0 || isBarrier(widths[from - 1].ev);
      let complete = startsNewMeasure;
      let measurePartial = false;
      let expectedOpts = beatOptionsOf(meterAt(score2, from));
      let freeMode = false;
      for (const it of items) {
        if (it.kind === "note" || it.kind === "rest") {
          if (!open) measureStartIndex = it.eventIndex;
          acc += it.ticks ?? 0;
          open = true;
        } else if (it.kind === "barline") {
          if (open && complete && !(measurePartial || it.partial) && !freeMode) {
            const beats = acc / TICKS_PER_BEAT;
            const expList = expectedOpts.map((t) => t / TICKS_PER_BEAT);
            const label = expList.map(trimNum).join("\u6216");
            if (!expList.some((o) => Math.abs(o - beats) < 1e-6)) {
              const underAll = expList.every((o) => beats < o);
              if (!underAll) {
                badges.push({ x: barX, text: `${trimNum(beats)}/${label} \u2717`, level: "error" });
              } else if (measureStartIndex !== firstTimedIndex && lastTimedIndex >= it.eventIndex) {
                badges.push({ x: barX, text: `${trimNum(beats)}/${label} \u26A0`, level: "warn" });
              }
            }
          }
          acc = 0;
          open = false;
          complete = true;
          measurePartial = !!it.partial;
          barX = it.x;
          if (it.beatAfter) {
            expectedOpts = beatOptionsOf(it.beatAfter);
            freeMode = false;
          } else if (it.freeAfter) {
            freeMode = true;
          }
        }
      }
    }
    const beams = [];
    const tuplets = [];
    const itemById = new Map(items.map((it) => [it.eventId, it]));
    const seenGroups = /* @__PURE__ */ new Set();
    const inkLeft = (m) => m.x + glyph.pad + (m.accW ?? 0) + (m.graceInk ?? 0);
    const beamX0 = (m) => inkLeft(m) + 1.5;
    const beamX1 = (m) => {
      const end = inkLeft(m) + glyph.nominalWidth - 0.5;
      if (!m.dot) return end;
      return inkLeft(m) + glyph.nominalWidth + 5 + (m.dot - 1) * glyph.dotGap + glyph.dotR + 1;
    };
    const clusterRight = (m) => {
      const s = clusterSpan(m, glyph.nominalWidth, glyph);
      return s.x + s.w;
    };
    for (const it of items) {
      if (it.kind !== "note" && it.kind !== "rest") continue;
      const gid = groupOfEvent.get(it.eventId);
      const g = gid ? groupById.get(gid) : void 0;
      if (!g) {
        if ((it.beams ?? 0) >= 1) {
          const x02 = beamX0(it);
          const x12 = beamX1(it);
          beams.push({ x0: x02, x1: x12, level: 1, gray: it.gray });
          if ((it.beams ?? 0) >= 2) beams.push({ x0: x02, x1: x12, level: 2, gray: it.gray });
          if ((it.beams ?? 0) >= 3) beams.push({ x0: x02, x1: x12, level: 3, gray: it.gray });
        }
        continue;
      }
      if (seenGroups.has(g.id)) continue;
      seenGroups.add(g.id);
      const members = g.memberIds.map((id) => itemById.get(id)).filter((m) => !!m);
      if (members.length === 0) continue;
      const groupGray = members.every((m) => m.gray);
      const first = members[0];
      const last = members[members.length - 1];
      const x0 = beamX0(first);
      const x1 = beamX1(last);
      if (g.tuplet) {
        for (let level = 1; level <= Math.max(0, first.beams ?? 0); level++) beams.push({ x0, x1, level, gray: groupGray });
        tuplets.push({ x0, x1, text: String(g.tuplet) });
        continue;
      }
      if (members.every((m) => (m.beams ?? 0) < 1)) continue;
      for (let level = 1; level <= Math.max(...members.map((m) => m.beams ?? 0)); level++) {
        let s = 0;
        while (s < members.length) {
          if ((members[s].beams ?? 0) < level) {
            s++;
            continue;
          }
          let end = s;
          while (end < members.length && (members[end].beams ?? 0) >= level) end++;
          beams.push({ x0: beamX0(members[s]), x1: beamX1(members[end - 1]), level, gray: groupGray });
          s = end;
        }
      }
    }
    positionDashes(items, glyph);
    const arcs = [];
    const hasMarks = (m) => !!m.tongue || !!m.techniques?.length || !!m.custom || !!m.staccato || !!m.fermata;
    const pushStub = (it, cutBefore, cutAfter) => {
      if (!cutBefore && !cutAfter) return;
      const x0 = inkLeft(it);
      const x1 = clusterRight(it);
      if (x1 - x0 < 10) return;
      arcs.push({
        x0,
        x1,
        lift: Math.min(hasMarks(it) ? 12 : 9, 7 + (x1 - x0) * 0.04),
        kind: "slur",
        octaveUp: it.octave ?? 0,
        tight: !hasMarks(it),
        flat: true,
        // 中间段（前后都断）两端都平；只有一侧断就只开那一侧
        ...cutBefore ? { openStart: true } : {},
        ...cutAfter ? { openEnd: true } : {}
      });
    };
    const pushArc = (a, b, chain2, kind) => {
      const x0 = inkLeft(a) + glyph.nominalWidth / 2;
      const x1 = inkLeft(b) + glyph.nominalWidth / 2;
      const span = x1 - x0;
      if (span < 10) return;
      const tight = !chain2.some(hasMarks);
      let beats = 0;
      if (kind === "slur" && chain2.length > 1) {
        for (const m of chain2) {
          const ev = byId.get(m.eventId);
          if (ev && "ticks" in ev) beats += ev.ticks;
        }
      }
      arcs.push({
        x0,
        x1,
        // 跨度越大弧越明显，但整体压扁（用户实测：上限 16→12、基数 10→7），
        // 给上方的换气 / 吐音标记留位置；tight 弧上限再压到 9（tie 5）
        lift: kind === "slur" ? Math.min(tight ? 9 : 12, 7 + span * 0.04) : tight ? 5 : 11,
        kind,
        octaveUp: chain2.reduce((m, i) => Math.max(m, i.octave ?? 0), 0),
        flat: kind === "slur" && (beats > 3 * TICKS_PER_BEAT || span > 160 * k),
        // 整条链上没有任何气息技法符号 → 弧线贴近音符画；有符号时绘制层
        // 按字母实际墨顶贴着让位（不再整条抬到记号行之上）
        tight,
        // 链首带 slideH → 弧线中央标 h。只在本行段含该音时为真，
        // 跨行续段不会重复标；断行 stub 弧不走 pushArc，也不标。
        ...kind === "slur" && chain2.some((i) => (i.techniques ?? []).includes("slideH")) ? { h: true } : {}
      });
    };
    for (const chain2 of slurChains) {
      const onLine = chain2.map((id) => itemById.get(id)).filter((m) => !!m);
      if (onLine.length === 0) continue;
      const cutBefore = chain2.indexOf(onLine[0].eventId) > 0;
      const cutAfter = chain2.lastIndexOf(onLine[onLine.length - 1].eventId) < chain2.length - 1;
      if (onLine.length >= 2) {
        pushArc(onLine[0], onLine[onLine.length - 1], onLine, "slur");
      } else {
        pushStub(onLine[0], cutBefore, cutAfter);
      }
    }
    for (const it of items) {
      const ev = byId.get(it.eventId);
      if (!ev || ev.kind !== "note") continue;
      for (const t of ev.ties ?? []) {
        if (t.kind !== "tie") continue;
        const target = itemById.get(t.to);
        if (!target) continue;
        pushArc(it, target, [it, target], "tie");
      }
    }
    for (const t of tuplets) {
      const marked = items.some(
        (it) => (it.kind === "note" || it.kind === "rest") && it.x + it.w >= t.x0 && it.x <= t.x1 && hasMarks(it)
      );
      const crossed = arcs.some((a) => a.x0 <= t.x1 && a.x1 >= t.x0);
      if (!marked && !crossed) t.low = true;
    }
    const chain = [];
    const anchors = [];
    for (const it of items) {
      if (it.kind === "directive") continue;
      chain.push(it);
      anchors.push(
        it.kind === "barline" ? it.x + it.w / 2 : opts.staffPitchMode && (it.kind === "note" || it.kind === "rest") ? it.x + glyph.pad + glyph.nominalWidth / 2 + (it.accW ?? 0) + (it.graceInk ?? 0) : it.x + 10 + (it.graceInk ?? 0)
      );
    }
    for (let k2 = 0; k2 < chain.length; k2 += 1) {
      const prevDashes = chain[k2 - 1]?.dashXs;
      const dashes = chain[k2].dashXs;
      const left = k2 === 0 ? -1e4 : ((prevDashes?.length ? prevDashes[prevDashes.length - 1] : anchors[k2 - 1]) + anchors[k2]) / 2;
      const right = k2 === chain.length - 1 ? 1e4 : ((dashes?.length ? dashes[dashes.length - 1] : anchors[k2]) + anchors[k2 + 1]) / 2;
      hitIndex.push({
        eventId: chain[k2].eventId,
        x: left,
        y: y - lineHeight / 2,
        w: right - left,
        h: lineHeight
      });
    }
    for (const it of items) {
      if (it.kind !== "directive") continue;
      hitIndex.push({ eventId: it.eventId, x: it.x, y: y + 14, w: it.w, h: 30 });
    }
    const previous = score2.events[from - 1];
    const lineEvents = score2.events.slice(from, to);
    const lineHasHairpin = lineEvents.some((e) => e.kind === "note" && (e.hairpin || e.hairpinTo));
    const lineHasDynamic = lineEvents.some((e) => e.kind === "note" && e.dynamic);
    const lyricYOff = lineHasHairpin ? 74 * k : lineHasDynamic ? 54 * k : plainLyricOffset;
    lines.push({
      index: li,
      y,
      lyricYOff,
      items,
      beams,
      arcs,
      badges,
      tuplets,
      voltas: [],
      pageBreakBefore: previous?.kind === "barline" && previous.breakAfter === "page",
      // 拍号画在让出来的那段空隙中间（右侧照旧离第一颗音有一点距离）
      ...leadMeter ? { leadingMeter: { meter: leadMeter, x: padding + lead * 0.45 } } : {},
      // 行前小节线（上一行行末那根）：连谱号 / 行首拍号的点击与高亮都挂在它身上
      ...prevLineEnd && prevLineEnd.kind === "barline" ? { leadingBarlineId: prevLineEnd.id, leadingBarlineIndex: from - 1 } : {},
      meterMoved
    });
  }
  const position = new Map(lines.flatMap((line, li) => line.items.map((it) => [it.eventId, { li, it }])));
  for (const e of score2.events) {
    if (e.kind !== "note" || !e.hairpin || !e.hairpinTo) continue;
    const a = position.get(e.id);
    const b = position.get(e.hairpinTo);
    if (!a || !b || b.li < a.li) continue;
    const segments = [];
    for (let li = a.li; li <= b.li; li++) {
      const line = lines[li];
      const x0 = li === a.li ? a.it.x + 10 * k + (a.it.graceInk ?? 0) : line.items[0]?.x ?? padding;
      const x1 = li === b.li ? b.it.x + 20 * k + (b.it.graceInk ?? 0) : Math.max(x0, ...line.items.map((it) => it.x + it.w));
      segments.push({ li, x0, x1 });
    }
    const length = segments.reduce((sum, s) => sum + Math.max(1, s.x1 - s.x0), 0);
    let done = 0;
    const opening = (fraction) => 8 * k * (e.hairpin === "cresc" ? fraction : 1 - fraction);
    for (const s of segments) {
      const span = Math.max(1, s.x1 - s.x0);
      (lines[s.li].hairpins ??= []).push({ x0: s.x0, x1: s.x1, kind: e.hairpin, startOpen: opening(done / length), endOpen: opening((done + span) / length) });
      done += span;
    }
  }
  {
    const barPos = /* @__PURE__ */ new Map();
    lines.forEach((ln, li) => {
      for (const it of ln.items) {
        if (it.kind === "barline") barPos.set(it.eventIndex, { li, x: it.x, w: it.w });
      }
    });
    const rightEdge = (li) => {
      let r2 = padding;
      for (const it of lines[li].items) r2 = Math.max(r2, it.x + it.w);
      return r2;
    };
    for (const [wall, last] of voltaRunLast) {
      const wallBar = score2.events[wall];
      const numbers = wallBar.volta ?? [];
      const manualOpen = wallBar.voltaOpen ?? false;
      const nb = nextBarIdxOf(last);
      const closes = nb >= 0 && score2.events[nb].repeat === "end" && !manualOpen;
      const endIdx = nb >= 0 ? nb : last;
      const wpRaw = barPos.get(wall);
      if (!wpRaw) continue;
      const wallLine = lines[wpRaw.li];
      const wallAtLineEnd = wallLine.items[wallLine.items.length - 1]?.eventIndex === wall && wpRaw.li + 1 < lines.length;
      const firstNoteX = (li) => {
        const ln = lines[li];
        const first = ln.items.find((it) => it.kind === "note" || it.kind === "rest") ?? ln.items[0];
        return first ? first.x : padding;
      };
      const wp = wallAtLineEnd ? { li: wpRaw.li + 1, x: firstNoteX(wpRaw.li + 1), w: 0 } : wpRaw;
      const ep = barPos.get(endIdx);
      const to = Math.max(wp.li, ep ? ep.li : wp.li);
      for (let li = wp.li; li <= to; li += 1) {
        const isWallSeg = li === wp.li;
        const isEndSeg = li === to;
        const open = !(closes && isEndSeg);
        const x0 = isWallSeg ? wp.x + wp.w / 2 : firstNoteX(li);
        const x1 = isEndSeg && ep ? ep.x + ep.w / 2 : rightEdge(li);
        if (x1 - x0 <= 10) continue;
        lines[li].voltas.push({
          x0,
          x1,
          numbers,
          ...open ? { open: true } : {},
          ...isWallSeg ? {} : { cont: true },
          // 开放段尾若是「非末遍房子」的跳回点（如 [1] 后面跟 [2]），标结构化 jump；
          // 封闭在真正 :| 上的房子不用标——那根线本身就是跳回记号。
          // 这个标记只进数据层，绘制层不再写「跳回」文字。
          ...isEndSeg && open && houseJumps(wall, numbers) ? { jump: true } : {}
        });
      }
    }
  }
  {
    const open = [];
    for (const line of lines) {
      const carried = open.length > 0;
      let contMarked = false;
      for (const it of line.items) {
        if (it.kind !== "note") continue;
        if (!it.octava && !contMarked && carried) {
          const seg = open[0];
          it.octavaCont = seg.kind;
          it.octavaContTo = seg.endId;
          contMarked = true;
        }
        if (it.octava && it.octavaTo) open.push({ endId: it.octavaTo, kind: it.octava });
        for (let si = open.length - 1; si >= 0; si -= 1) {
          if (open[si].endId === it.eventId) open.splice(si, 1);
        }
      }
    }
  }
  let rowsBottom = padTop + titleHeight;
  if (!opts.lineHeight && !opts.positions && !opts.staffPitchMode) {
    const boxesByEvent = /* @__PURE__ */ new Map();
    for (const box of hitIndex) {
      const boxes = boxesByEvent.get(box.eventId) ?? [];
      boxes.push(box);
      boxesByEvent.set(box.eventId, boxes);
    }
    for (const line of lines) {
      const rowNotes = line.items.filter((it) => it.kind === "note");
      const rowVerses = Math.max(0, ...rowNotes.map((it) => Math.max(
        ...(it.lyrics ?? []).map((word, i) => word ? i + 1 : 0),
        ...(byId.get(it.eventId)?.kind === "note" ? byId.get(it.eventId).lyricLinks ?? [] : []).map((link, i) => link ? i + 1 : 0),
        0
      )));
      const hairpin = !!line.hairpins?.length || rowNotes.some((it) => it.hairpin);
      const dynamic = rowNotes.some((it) => it.dynamic);
      const lowBottom = Math.max(21, ...rowNotes.map((it) => (it.octave ?? 0) < 0 ? 19 - (it.octave ?? 0) * 7 : 0));
      line.lyricYOff = Math.max(hairpin ? 74 * k : dynamic ? 54 * k : plainLyricOffset, lowBottom * k + lyricFont * 0.65);
      const up = Math.max(
        24,
        hasCue ? CUE_UP_NEED : 0,
        ...line.arcs.map((a) => 38 + a.octaveUp * 7),
        line.tuplets.length ? 38 : 0,
        line.voltas.length ? 44 : 0,
        line.items.some((it) => it.kind === "jump" || it.breath || it.bpmAfter || it.patchAfter || it.unisonAfter || it.splitAfter) ? 54 : 0,
        ...rowNotes.map((it) => it.custom || it.tongue || it.fermata || it.staccato || it.techniques?.length || it.keyChange || it.octava || it.octavaCont ? 54 + Math.max(0, it.octave ?? 0) * 7 : 17 + Math.max(0, it.octave ?? 0) * 7)
      );
      const down = Math.max(
        21,
        hairpin ? 56 : dynamic ? 40 : 0,
        ...rowNotes.map((it) => (it.octave ?? 0) < 0 ? 19 + -(it.octave ?? 0) * 7 : 0),
        rowVerses ? line.lyricYOff / k + ((rowVerses - 1) * lyricStep + lyricFont * 0.6) / k : 0
      );
      const rowGap = Math.max(12 + lineGap, MIN_ROW_BAND - (up + down));
      const rowHeight = up + down + rowGap;
      line.above = Math.max(0, Math.min(rowHeight, up + rowGap / 2)) * k;
      line.height = rowHeight * k;
      if (line.index === 0 && title && !hasCue && !line.voltas.length && !rowNotes.some((it) => it.tongue || it.fermata || it.custom || it.techniques?.length || it.octava)) {
        const titleBottom = Math.max(
          title.subY + lyricFont * 0.6,
          title.tempoY + lyricFont * 0.6,
          title.rightLines.length ? title.colY + 4 + (title.rightLines.length - 1) * title.rowH + lyricFont * 0.6 : 0
        );
        const baseline = Math.max(title.y + notationDigitInkHeight(fontSize) * 9.17, titleBottom + notationDigitInkHeight(fontSize) * 2.2 + 4 * k);
        const oldAbove = line.above;
        line.above = Math.min(oldAbove, baseline - titleBottom - 4 * k);
        line.height += line.above - oldAbove;
        rowsBottom = baseline - line.above;
        title.height = baseline - padTop - oldAbove;
      }
      const oldY = line.y;
      line.y = rowsBottom + line.above;
      for (const it of line.items) for (const box of boxesByEvent.get(it.eventId) ?? []) {
        if (box.h === lineHeight) {
          box.y = rowsBottom;
          box.h = line.height;
        } else box.y += line.y - oldY;
      }
      rowsBottom += line.height;
    }
  } else rowsBottom += lines.length * lineHeight;
  addPlaybackAnchors(lines, glyph);
  const lyricLines = projectLyricLines(score2.events, lines.map((line) => ({
    left: line.items[0]?.x ?? padding,
    right: Math.max(padding, ...line.items.map((it) => it.x + it.w)),
    notes: line.items.filter((it) => it.kind === "note").map((it) => {
      return {
        id: it.eventId,
        x: noteDigitCenter(it, glyph),
        widths: (it.lyrics ?? []).map((word) => lyricTextWidth(word, lyricFont)),
        offsets: (it.lyrics ?? []).map((word) => lyricTextOffset(word, lyricFont))
      };
    })
  })), lyricFont);
  lines.forEach((line, i) => {
    if (lyricLines[i].length) line.lyricLines = lyricLines[i];
  });
  if (score2.part?.lyricColors?.some((c) => c)) lines.forEach((line) => {
    line.lyricColors = score2.part.lyricColors;
  });
  const cues = placeCueStaves(score2, { lines, lineHeight, unit, fontSize });
  return {
    lines,
    unit,
    lineHeight,
    glyph,
    hitIndex,
    title,
    width: opts.contentWidth,
    height: rowsBottom + padBottom,
    naturalWidth: naturalMax,
    ...cues.length ? { cues } : {}
  };
}
function noteDigitCenter(it, g = GLYPH) {
  return it.x + g.pad + (it.accW ?? 0) + (it.graceInk ?? 0) + g.nominalWidth / 2;
}
function placeCueStaves(score2, ctx) {
  const cues = (score2.cues ?? []).filter((c) => c.events?.length);
  if (!cues.length) return [];
  const out = [];
  const g = deriveGlyph(ctx.fontSize);
  for (const cue of cues) {
    let rows = [];
    if (cue.anchorId) {
      const line = ctx.lines.find((ln) => ln.items.some((it) => it.eventId === cue.anchorId));
      const item = line?.items.find((it) => it.eventId === cue.anchorId);
      if (line && item) {
        const x1 = line.items[line.items.length - 1];
        rows.push({
          line,
          x0: item.x,
          x1: x1.x + x1.w,
          anchorX: noteDigitCenter(item, g),
          anchorY: line.y,
          anchorItem: item
        });
      }
    } else {
      for (const line of ctx.lines) {
        const bars = line.items.filter((it) => it.kind === "barline" && it.measure !== void 0);
        const inRange = bars.filter((b) => b.measure >= (cue.anchorStart ?? 1) && b.measure <= (cue.anchorEnd ?? cue.anchorStart ?? 1));
        if (!inRange.length) continue;
        const firstM = Math.min(...inRange.map((b) => b.measure));
        const prev = bars.find((b) => b.measure === firstM - 1);
        const lastBar = inRange.reduce((a, b) => b.measure > a.measure ? b : a);
        const x0 = prev ? prev.x + prev.w : line.items[0]?.x ?? 0;
        const firstNote = line.items.filter((it) => (it.kind === "note" || it.kind === "rest") && !it.hidden && !it.multibar && !it.multibarCont && !it.repeatBar && it.x + it.w >= x0).reduce((a, b) => !a || b.x < a.x ? b : a, void 0);
        rows.push({
          line,
          // 锚段左边界 = 前一小节线右缘（第 1 小节或行首没有前线时用行首）
          x0,
          x1: lastBar.x + lastBar.w,
          anchorX: firstNote ? noteDigitCenter(firstNote, g) : x0,
          anchorY: line.y,
          ...firstNote ? { anchorItem: firstNote } : {}
        });
      }
    }
    if (!rows.length) continue;
    const cueFont = Math.max(12, ctx.fontSize * 0.62);
    const mini = layoutScore(
      { version: 2, meta: { ...score2.meta, title: "", sub: "", notes: [] }, events: cue.events, groups: cue.groups ?? [] },
      { contentWidth: 1e6, fitWidth: true, showTitle: false, padding: 0, rightPadding: 0, justify: false, fontSize: cueFont, unit: ctx.unit * 0.62 }
    );
    for (let ri = 0; ri < Math.min(rows.length, mini.lines.length); ri += 1) {
      const row = rows[ri];
      const items = mini.lines[ri].items.filter((it) => it.kind === "note" || it.kind === "rest" || it.kind === "barline");
      if (!items.length) continue;
      const cx0 = items[0].x;
      const cx1 = items[items.length - 1].x + items[items.length - 1].w;
      const avail = row.x1 - row.x0;
      const natural = cx1 - cx0;
      const ratio = avail / Math.max(1, natural);
      const scale = natural >= avail ? Math.max(0.5, ratio) : Math.min(ratio, 1.3);
      const mapX = (x) => row.x0 + (x - cx0) * scale;
      const mapped = items.map((it) => ({
        ...it,
        x: mapX(it.x),
        w: it.w * scale,
        ...it.dashXs ? { dashXs: it.dashXs.map(mapX) } : {},
        ...it.playXs ? { playXs: it.playXs.map((p) => ({ ...p, x: mapX(p.x) })) } : {}
      }));
      const beams = mini.lines[ri].beams.map((b) => ({
        ...b,
        x0: mapX(b.x0),
        x1: mapX(b.x1)
      }));
      const ck = cueFont / 21;
      const k = ctx.fontSize / 21;
      const bandHalf = Math.min(row.line.above ?? ctx.lineHeight / 2, (CUE_UP_NEED + 4) * k);
      const hasLowDots = cue.events.some((e) => e.kind === "note" && e.octave !== void 0 && e.octave < 0);
      const looseY = row.line.y - bandHalf + 22 * ck + 4 - (hasLowDots ? 2 * k : 0);
      const leftEdge = Math.min(row.x0, mapped[0]?.x ?? row.x0);
      const rightEdge = Math.max(...mapped.map((it) => it.x + it.w), leftEdge);
      out.push({
        lineIndex: row.line.index,
        ...cue.name ? { name: cue.name } : {},
        y: looseY,
        nameX: row.x0,
        items: mapped,
        beams,
        glyph: mini.glyph,
        cueId: cue.id,
        ...cue.anchorId ? { anchorId: cue.anchorId } : {},
        anchorX: row.anchorX,
        anchorY: row.anchorY,
        ...row.anchorItem ? { anchorItem: row.anchorItem } : {},
        hit: {
          x0: leftEdge - 8 * ck,
          y0: looseY - cueFont * 0.9,
          x1: rightEdge + 8 * ck,
          y1: looseY + cueFont * 1.3
          // 减时线画在基线下方
        }
      });
    }
  }
  return out;
}
function trimNum(n) {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

// src/v2/gb.ts
var GB_STANDARD_LABEL = "GB/T 46845\u20142025";
var GB_CLAUSES = {
  /** 单位拍分明：拍与拍之间减时线不可连写 */
  beatGroups: {
    id: "\xA76.3.13.1",
    text: "\u5355\u4F4D\u62CD\u5206\u660E\uFF0C\u4E24\u4E2A\u5355\u4F4D\u62CD\u4E4B\u95F4\u7684\u51CF\u65F6\u7EBF\u4E0D\u53EF\u8FDE\u5199\uFF08\u62CD\u5185\u7EC4\u4E0D\u80FD\u8DE8\u62CD\uFF09"
  },
  /** 时值二等分体系 */
  duration: {
    id: "\xA76.3.5",
    text: "\u97F3\u7B26\u65F6\u503C\u6309\u4E8C\u7B49\u5206\u539F\u5219\u6784\u6210\uFF1A\u9644\u70B9\u4E0E\u589E\u65F6\u7EBF\u3001\u51CF\u65F6\u7EBF\u7684\u5199\u6CD5\u6709\u56FA\u5B9A\u7EC4\u5408"
  },
  /** 连音符 */
  tuplet: {
    id: "\xA76.3.12",
    text: "\u8FDE\u97F3\u7B26\u5404\u6210\u5458\u65F6\u503C\u6309\u8FDE\u97F3\u6570\u5747\u5206\u539F\u65F6\u503C\uFF0C\u8FDE\u97F3\u53F7\u6807\u5728\u8BB0\u53F7\u5F0F\u4E0A\u65B9"
  },
  /** 拍号 */
  meter: {
    id: "\xA76.3.11.1",
    text: "\u62CD\u53F7\u7528\u5206\u6570\u6807\u8BB0\uFF0C\u5206\u6BCD\u53EA\u80FD\u662F 2\u30014\u30018\u300116\uFF1B\u62CD\u53F7\u53D8\u66F4\u987B\u7D27\u8DDF\u5C0F\u8282\u7EBF"
  },
  /** 完全 / 不完全小节（含弱起） */
  measure: {
    id: "\xA76.3.14",
    text: "\u4E0D\u5B8C\u5168\u5C0F\u8282\uFF08\u5F31\u8D77\uFF09\u5E94\u4E0E\u5176\u524D\u6216\u5176\u540E\u7684\u5C0F\u8282\u4E92\u8865\u6210\u5B8C\u5168\u5C0F\u8282"
  },
  /** 小节线体式 */
  barline: {
    id: "\xA75.2",
    text: "\u5C0F\u8282\u7EBF\u7A7F\u8FC7\u4E00\u884C\u8C31\u8868\uFF1B\u7EC8\u6B62\u7EBF\u3001\u6BB5\u843D\u7EBF\u7684\u5F62\u6001\u5404\u6709\u89C4\u5B9A"
  },
  /** 连线 */
  slur: {
    id: "\xA77.10",
    text: "\u8FDE\u7EBF\u5E94\u6C34\u5E73\u8BB0\u5728\u97F3\u7B26\u4E0A\u65B9\uFF0C\u4E24\u7AEF\u5BF9\u51C6\u8D77\u6B62\u97F3\u7B26\uFF1B\u5EF6\u97F3\u7EBF\u6BCF\u6B21\u53EA\u8FDE\u4E24\u4E2A\u540C\u97F3"
  },
  /** 渐变力度 */
  hairpin: {
    id: "\xA77.3.3",
    text: "\u6E10\u5F3A / \u6E10\u5F31\u53F7\u7531\u4E24\u6761\u9010\u6E10\u5F20\u5408\u7684\u7EBF\u6784\u6210\uFF0C\u8D77\u70B9\u4E0E\u7EC8\u70B9\u987B\u843D\u5728\u660E\u786E\u7684\u97F3\u7B26\u4E0A"
  },
  /** 反复记号 */
  repeat: {
    id: "\xA75.8",
    text: "\u6BB5\u843D\u53CD\u590D\u53F7\u3001\u8DF3\u623F\u5B50\u4E0E\u6BB5\u6B21\u5E8F\u53F7\u3001D.C./D.S. \u7B49\u53CD\u590D\u8BB0\u53F7\u7684\u5F62\u6001\u4E0E\u7528\u6CD5"
  },
  /** 小节反复号 */
  repeatBar: {
    id: "\xA75.8.4",
    text: "\u5C0F\u8282\u53CD\u590D\u53F7\u8868\u793A\u672C\u5C0F\u8282\u4E0E\u524D\u9762\u7684\u5C0F\u8282\u5B8C\u5168\u76F8\u540C\uFF0C\u53CD\u590D\u53F7\u66FF\u4EE3\u6574\u5C0F\u8282\u7684\u8BB0\u8C31"
  }
};
function gbNote(key) {
  const c = GB_CLAUSES[key];
  return `\uFF08\u4F9D\u636E ${GB_STANDARD_LABEL} ${c.id}\uFF1A${c.text}\uFF09`;
}

// src/v2/validate.ts
function validateGroups(score2) {
  if (score2.parts?.length) {
    return [{ ...score2, parts: void 0 }, ...score2.parts.map((p) => ({ ...score2, events: p.events, groups: p.groups, part: p, parts: void 0 }))].flatMap((s) => validateGroups(s).map((v) => ({ ...v, message: `${s.part?.name ?? "\u58F0\u90E8 1"}\uFF1A${v.message}` })));
  }
  const out = [];
  const index = /* @__PURE__ */ new Map();
  score2.events.forEach((e, i) => index.set(e.id, i));
  for (const [i, e] of score2.events.entries()) {
    if (e.kind === "barline" && e.beatAfter && !validMeter(e.beatAfter)) out.push({ code: "E2", message: `\u62CD\u53F7\u4E0D\u5408\u6CD5\uFF1A${e.beatAfter}${gbNote("meter")}` });
    if (e.kind === "barline" && e.bpmAfter !== void 0 && (!Number.isFinite(e.bpmAfter) || e.bpmAfter < 20 || e.bpmAfter > 300)) out.push({ code: "E2", message: `\u901F\u5EA6\u4E0D\u5408\u6CD5\uFF08\u5E94\u4E3A 20-300\uFF09\uFF1A${e.bpmAfter}` });
    if (e.kind === "barline" && e.patchAfter !== void 0 && (!Number.isInteger(e.patchAfter) || e.patchAfter < 0 || e.patchAfter > 255)) out.push({ code: "E2", message: `\u97F3\u8272\u53F7\u4E0D\u5408\u6CD5\uFF08\u5E94\u4E3A 0-255 \u7684\u6574\u6570\uFF09\uFF1A${e.patchAfter}` });
    if (e.kind === "note" && e.hairpinTo) {
      const target = index.get(e.hairpinTo) ?? -1;
      if (!e.hairpin || target <= i || score2.events[target]?.kind !== "note") out.push({ code: "I5", message: `\u6E10\u5F3A/\u6E10\u5F31\u7EC8\u70B9\u5FC5\u987B\u662F\u540C\u58F0\u90E8\u7684\u540E\u7EED\u97F3\u7B26${gbNote("hairpin")}` });
    }
  }
  {
    let start = 0;
    let no = 1;
    for (let i = 0; i <= score2.events.length; i += 1) {
      const e = score2.events[i];
      if (i === score2.events.length || e.kind === "barline") {
        const timed = score2.events.slice(start, i).filter((q) => isTimed(q));
        const rb = timed.filter((q) => q.kind === "rest" && q.repeatBar);
        if (rb.length && timed.length > rb.length) {
          out.push({ code: "E2", message: `\u7B2C ${no} \u5C0F\u8282\u662F\u5C0F\u8282\u53CD\u590D\uFF08\u{1D10D}\uFF09\uFF0C\u4E0D\u80FD\u518D\u5199\u5176\u4ED6\u97F3\u7B26${gbNote("repeatBar")}` });
        }
        start = i + 1;
        no += 1;
      }
    }
  }
  for (const g of score2.groups) {
    if (g.id === "" || g === void 0) continue;
    const members = g.memberIds.map((id) => score2.events[index.get(id) ?? -1]);
    if (members.some((m) => m === void 0)) {
      out.push({ code: "E1", groupId: g.id, message: "\u6210\u5458 id \u4E0D\u5B58\u5728\u4E8E events" });
      continue;
    }
    if (members.some((m) => !isTimed(m))) {
      out.push({ code: "E2", groupId: g.id, message: "\u6210\u5458\u5FC5\u987B\u662F note / rest" });
      continue;
    }
    const sum = members.reduce((a, m) => a + m.ticks, 0);
    if (sum !== g.totalTicks) {
      out.push({
        code: "I1",
        groupId: g.id,
        message: `\u03A3 \u6210\u5458\u65F6\u503C ${sum} \u2260 \u7EC4\u603B\u65F6\u503C ${g.totalTicks}`
      });
    }
    const meter = meterAt(score2, index.get(g.memberIds[0]) ?? 0);
    const options = meterBeatOptions(meter).filter((b) => Number.isFinite(b) && b > 0);
    const capBeats = options.length ? Math.max(...options) : 4;
    const maxGroup = !g.tuplet ? score2.format === 3 ? groupTicks(meter) : TICKS_PER_BEAT : capBeats * TICKS_PER_BEAT;
    if (g.totalTicks > maxGroup) {
      out.push({
        code: "I2",
        groupId: g.id,
        message: `\u7EC4\u603B\u65F6\u503C ${g.totalTicks} \u8D85\u8FC7\u62CD\u7EC4\u4E0A\u9650\uFF08${maxGroup} tick\uFF09${gbNote("beatGroups")}`
      });
    }
    const positions = g.memberIds.map((id) => index.get(id)).sort((a, b) => a - b);
    const lo = positions[0];
    const hi = positions[positions.length - 1];
    const inside = new Set(positions);
    const gaps = [];
    for (let i = lo; i <= hi; i++) {
      const ev = score2.events[i];
      if (!inside.has(i)) gaps.push(ev);
    }
    if (gaps.length > 0) {
      out.push({
        code: "I3",
        groupId: g.id,
        message: `\u6210\u5458\u4E0D\u8FDE\u7EED\uFF0C\u4E2D\u95F4\u5939\u4E86 ${gaps.length} \u4E2A\u522B\u7684\u4E8B\u4EF6\uFF08\u9996\u4E2A ${gaps[0].kind}\uFF09`
      });
    }
    if (!isLegalTick(g.totalTicks) && !normalizeDslDuration(g.totalTicks, 0)) {
      out.push({
        code: "I4",
        groupId: g.id,
        message: `\u7EC4\u603B\u65F6\u503C ${g.totalTicks} \u4E0D\u662F\u5408\u6CD5 tick\uFF08\u5019\u9009 ${LEGAL_TICKS.join("/")}\uFF09${gbNote("duration")}`
      });
    }
    const tupletN = g.tuplet;
    const validTupletN = Number.isInteger(tupletN) && (tupletN ?? 0) >= 2 && (tupletN ?? 0) <= MAX_TUPLET_NOTES;
    const uniformTuplet = validTupletN && members.length === tupletN && isUniformTupletTicks(g.totalTicks, tupletN ?? 1, members.map((m) => m.ticks));
    for (const m of members) {
      if (!uniformTuplet && !isLegalTick(m.ticks)) {
        out.push({
          code: "I4",
          groupId: g.id,
          message: `\u6210\u5458 ${m.id} \u65F6\u503C ${m.ticks} \u4E0D\u662F\u5408\u6CD5 tick${gbNote("duration")}`
        });
      }
    }
  }
  {
    const outDeg = /* @__PURE__ */ new Map();
    const inDeg = /* @__PURE__ */ new Map();
    for (const e of score2.events) {
      if (e.kind !== "note") continue;
      for (const t of e.ties ?? []) {
        if (t.kind !== "slur") continue;
        outDeg.set(e.id, (outDeg.get(e.id) ?? 0) + 1);
        inDeg.set(t.to, (inDeg.get(t.to) ?? 0) + 1);
      }
    }
    for (const [id, n] of outDeg) {
      if (n > 1) {
        out.push({
          code: "I5",
          message: `\u97F3\u5E8F ${(index.get(id) ?? 0) + 1} \u6709 ${n} \u6761\u5916\u5411\u8FDE\u7EBF\uFF1A\u8FDE\u7EBF\u4E0D\u80FD\u5206\u53C9`
        });
      }
    }
    for (const [id, n] of inDeg) {
      if (n > 1) {
        out.push({
          code: "I5",
          message: `\u97F3\u5E8F ${(index.get(id) ?? 0) + 1} \u6709 ${n} \u6761\u5185\u5411\u8FDE\u7EBF\uFF1A\u8FDE\u7EBF\u4E0D\u80FD\u5E76\u6D41`
        });
      }
    }
  }
  return out;
}

// scripts/build-skill-validator.ts
var file = process.argv[2];
if (!file) {
  console.error("\u7528\u6CD5: node validate.mjs <\u8C31\u9762.jps>");
  process.exit(2);
}
var text;
try {
  text = readFileSync(file, "utf-8");
} catch {
  console.error(`\u65E0\u6CD5\u8BFB\u53D6\u6587\u4EF6\uFF1A${file}`);
  process.exit(2);
}
var failed = false;
var r = parseDsl(text);
for (const e of r.errors) {
  failed = true;
  console.log(`[\u89E3\u6790\u9519\u8BEF] ${e}`);
}
if (!r.score) {
  console.log("FAIL");
  process.exit(1);
}
var score = r.score;
var L = layoutScore(score, { contentWidth: 1e5 });
var warns = 0;
for (const line of L.lines) {
  for (const b of line.badges) {
    if (b.level === "error") failed = true;
    else warns += 1;
    console.log(`[\u5C0F\u8282\u62CD\u6570${b.level === "error" ? "\u9519\u8BEF" : "\u8B66\u544A"}] ${b.text}`);
  }
}
for (const v of validateGroups(score)) {
  failed = true;
  console.log(`[${v.code}] ${v.message}`);
}
for (const issue of ensembleIssues(score)) {
  failed = true;
  console.log(`[\u58F0\u90E8\u5BF9\u9F50] ${issue}`);
}
function musicalContent(s) {
  return { meta: s.meta, parts: scoreParts(s).map((p) => {
    const eventIndex = new Map(p.events.map((e, i) => [e.id, i]));
    const groups = [...p.groups].sort((a, b) => (eventIndex.get(a.memberIds[0]) ?? 0) - (eventIndex.get(b.memberIds[0]) ?? 0));
    const groupIndex = new Map(groups.map((g, i) => [g.id, i]));
    return {
      id: p.id,
      name: p.name,
      gain: p.gain,
      muted: !!p.muted,
      solo: !!p.solo,
      events: p.events.map((e) => {
        const { id: _id, originId: _origin, ...rest } = e;
        return {
          ...rest,
          ..."groupId" in e ? { groupId: e.groupId ? groupIndex.get(e.groupId) : void 0 } : {},
          ...e.kind === "note" && e.ties ? { ties: e.ties.map((t) => ({ ...t, to: eventIndex.get(t.to) })) } : {},
          ...e.kind === "note" && e.hairpinTo ? { hairpinTo: eventIndex.get(e.hairpinTo) } : {}
        };
      }),
      groups: groups.map(({ id: _id, auto: _auto, memberIds, ...g }) => ({ ...g, memberIds: memberIds.map((id) => eventIndex.get(id)) }))
    };
  }) };
}
var rt = parseDsl(serializeDsl(score));
var original = score.format === 3 ? musicalContent(score) : score;
var reopened = score.format === 3 && rt.score ? musicalContent(rt.score) : rt.score;
if (JSON.stringify(reopened) !== JSON.stringify(original) || rt.errors.length > 0) {
  failed = true;
  console.log("[round-trip] \u5E8F\u5217\u5316\u56DE\u8BFB\u4E0D\u4E00\u81F4\uFF0C\u6587\u4EF6\u4FDD\u5B58\u540E\u518D\u6253\u5F00\u4F1A\u53D8\u5F62");
}
var measures = score.events.filter((e) => e.kind === "barline").length;
var graces = score.events.reduce(
  (a, e) => a + (e.kind === "note" ? (e.graceBefore?.length ?? 0) + (e.graceAfter?.length ?? 0) : 0),
  0
);
console.log(
  `\u2014\u2014 ${score.meta.title}\uFF1A${measures} \u6761\u5C0F\u8282\u7EBF\uFF0C${score.events.filter((e) => e.kind === "note").length} \u97F3${graces ? `\uFF08\u542B ${graces} \u9897\u501A\u97F3\uFF09` : ""}\uFF0C${score.groups.length} \u4E2A\u62CD\u5185\u7EC4${warns ? `\uFF0C${warns} \u5904\u62CD\u6570\u8B66\u544A` : ""}`
);
console.log(failed ? "FAIL" : "PASS");
process.exit(failed ? 1 : 0);
