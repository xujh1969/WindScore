// Run with esbuild --bundle --platform=node --format=esm (Node 20+).
import assert from 'node:assert/strict';
import { parseDsl } from '../src/v2/dsl';
import { readAlignment, scoreGuide } from '../src/v2/alignment';
import { estimateTempo } from '../src/v2/beat';
import { scaleTempo, secToTick, tickToSec } from '../src/v2/tempo';

const score = parseDsl('@format 3\n@title Test\n@beat 4/4\n@key 1=C\n@bpm 120\n1/ 2/ 3 4 5 | 速110.25 6 7 1 2 | 1 2 3 4 | 5 6 7 1 ||').score;
const guide = scoreGuide(score, 8.5);
assert.equal(guide.times.length, 17);
assert.ok(Math.abs(guide.times[5] - 2 - 60 / 110.25) < 1e-9);
const file = new File(['abc'], 'solo.mp3');
const json = {
  format: 'windscore-alignment', version: 1,
  audio: [{ durationSec: 8.5, sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' }],
  score: { ticksPerQuarter: 6720, totalTicks: guide.totalTicks },
  beats: guide.times.map((timeSec, beat) => ({ beat, timeSec })),
  notes: guide.notes.map((n, i) => ({
    scoreTick: n.startTick, midi: n.midi, endTick: n.endTick,
    startSec: i === 1 ? .28 : guide.times[Math.floor(n.startTick / 6720)],
    endSec: guide.times[Math.ceil(n.endTick / 6720)], source: i === 1 ? 'observed' : 'interpolated',
  })),
};
const load = () => readAlignment(JSON.stringify(json), score, [file], 8.5);
const { draft } = await load();
const map = { ...draft, kind: 'curve' as const, scoreOriginBeat: 0 };
assert.equal(tickToSec(map, 3360), .28);
assert.equal(tickToSec(scaleTempo(map, 2), 3360), .14);
for (let tick = 0; tick < guide.totalTicks; tick += 53)
  assert.ok(Math.abs(secToTick(map, tickToSec(map, tick)) - tick) < 1e-6);
await assert.rejects(readAlignment(JSON.stringify(json), score, [new File(['xyz'], file.name)], 8.5), /音频不匹配/);
json.notes[1].midi++;
await assert.rejects(load(), /乐谱/);
json.notes[1].midi--;
json.beats[2].timeSec = 0;
await assert.rejects(load(), /拍点/);

// One pitched instrument, no vocals or drums. Use an independent clock for the synth.
const sr = 11025, x = new Float32Array(Math.ceil(sr * 8.6));
for (const n of guide.notes) {
  const start = n.startTick === 3360 ? .25 : guide.times[n.startTick / 6720];
  const end = n.endTick === 3360 ? .25 : guide.times[n.endTick / 6720];
  const hz = 440 * 2 ** ((n.midi - 69) / 12);
  for (let i = Math.round(start * sr); i < (end - .04) * sr; i++) x[i] = .4 * Math.sin(i * hz * 2 * Math.PI / sr);
}
const result = estimateTempo(x, sr, { guide, scoreBpm: guide.bpm });
assert.equal(result?.beatTimes.length, guide.times.length);
assert.ok(result!.beatTimes.every((t, i) => Math.abs(t - guide.times[i]) < .16));
console.log('ALIGNMENT PASS');
