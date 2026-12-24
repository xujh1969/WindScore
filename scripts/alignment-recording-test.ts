// Local regression: score and recordings only. The old manual anchor is used solely for assertions.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { scoreGuide } from '../src/v2/alignment';
import { estimateTempo, scoreNoteOnsets } from '../src/v2/beat';
import { parseDsl } from '../src/v2/dsl';
import { expandScore } from '../src/v2/expand';
import { beatToSec } from '../src/v2/tempo';

const sr = 44100;
for (const song of ['花房姑娘', '天边']) {
  const path = `music/${song}/${song}`;
  const score = expandScore(parseDsl(readFileSync(path + '.jps', 'utf8')).score, { tolerateEnsemble: true }).score!;
  const decode = (suffix: string) => {
    const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', path + suffix + '.mp3', '-ac', '1', '-ar', String(sr), '-f', 'f32le', '-'], { maxBuffer: 100e6 });
    return new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
  };
  const backing = decode('_去人声伴奏'), lead = decode('_人声');
  const guide = scoreGuide(score, backing.length / sr);
  for (const [samples, melody] of [[backing, undefined], [backing, lead], [lead, undefined]] as const) {
    const est = estimateTempo(samples, sr, { guide, scoreBpm: guide.bpm, scoreBeats: guide.totalTicks / 6720,
      noteOnsets: scoreNoteOnsets(score), melody })!;
    const at = (beat: number) => beatToSec({ kind: 'curve', beatTimes: est.beatTimes, scoreOriginBeat: 0 }, beat);
    console.log(song, melody ? 'both' : samples === backing ? 'backing' : 'lead', est.bpm, at(0), at(4.5));
    assert.equal(est.beatTimes.length, guide.times.length);
    assert.ok(est.beatTimes.every((t, i, a) => !i || t > a[i - 1]));
    if (song === '花房姑娘') {
      for (const b of [4.5, 68, 164, 292, 388, 516, 548]) {
        const error = at(b) - ((b + 2.5) * 60 / 117.42 - .072);
        assert.ok(Math.abs(error) < .1, `beat ${b}: ${error}s from manual grid`);
      }
    } else {
      assert.ok(Math.abs(at(168) - 89.72) < .15 && Math.abs(at(380) - 198.91) < .15);
    }
  }
}
