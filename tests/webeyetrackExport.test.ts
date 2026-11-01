import { describe, expect, it } from 'vitest';
import { webEyeTrackMethod, webEyeTrackRevision } from '../configs/gaze';
import { serializeSession } from '../frontend/data/export';
import { parseSessionJson } from '../frontend/data/import';
import { analysisFixture } from './analysisFixture';

describe('WebEyeTrack export provenance and historical compatibility', () => {
  it('round trips optional model metadata and pre-affine coordinates, excluding biometric payloads', () => {
    const session = analysisFixture(); session.source = 'webeyetrack';
    session.gaze_engine = { model_revision: webEyeTrackRevision, calibration_method: webEyeTrackMethod, smoothing: 'none', clipping: false };
    session.samples[0] = { ...session.samples[0], model_x: -20, model_y: 85, captured_at_ms: 95 };
    const raw = JSON.parse(serializeSession(session, 'json'));
    raw.samples[0].embedding = ['private']; raw.gaze_engine.weights = 'private';
    const imported = parseSessionJson(JSON.stringify(raw));
    expect(imported).toEqual(session);
    const csv = serializeSession(imported, 'csv');
    expect(csv).toContain('model_x,model_y,model_revision,calibration_method,smoothing,clipping');
    expect(csv).toContain(webEyeTrackRevision); expect(csv).not.toContain('private');
    expect(JSON.parse(serializeSession(imported, 'jsonl')).gaze_engine).toEqual(session.gaze_engine);
  });
  it('preserves old WebGazer sessions without inventing new metadata', () => {
    const session = analysisFixture(); session.source = 'webgazer';
    const imported = parseSessionJson(serializeSession(session, 'json'));
    expect(imported).toEqual(session); expect(imported).not.toHaveProperty('gaze_engine');
    expect(imported.samples[0]).not.toHaveProperty('model_x');
  });
  it('rejects malformed optional model fields', () => {
    const session = analysisFixture();
    expect(() => parseSessionJson(JSON.stringify({ ...session, gaze_engine: { clipping: true } }))).toThrow('眼动引擎配置无效');
    expect(() => parseSessionJson(JSON.stringify({ ...session, samples: [{ ...session.samples[0], model_x: 'bad' }] }))).toThrow('眼动样本结构');
  });
});
