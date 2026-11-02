import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// The answer, chart and two independent render paths must describe the same observation.
test('purple scan and both projectors agree on marker-local 135° / 45°', () => {
  const app = new URL('../../MachikaneAR.swiftpm/', import.meta.url);
  const read = (path) => readFileSync(new URL(path, app));
  const config = read('Sources/Game/FinalPuzzleConfig.swift').toString();
  const shaderBytes = read('Sources/Resources/adopted-surface.metal.txt');
  const shader = shaderBytes.toString().replaceAll('\r\n', '\n');
  const geometry = read('Sources/Game/OfflineProjectionGeometry.swift').toString();
  const chart = JSON.parse(read('Sources/Resources/offline-chart.json'));
  const metadata = JSON.parse(read('Sources/MetalLibrary/adopted-surface-library.json'));
  const match = config.match(/requiredFilter:\s*\.purple,\s*targetYawDegrees:\s*([\d.]+),\s*targetElevationDegrees:\s*([\d.]+)/);
  assert.ok(match, 'purple scan configuration exists');
  const [yaw, elevation] = match.slice(1).map(Number);
  assert.equal(yaw, 135);
  assert.equal(elevation, 45);
  assert.deepEqual(chart.projectionReference.targets.C, { filter: 'PURPLE', yawDeg: yaw, elevationDeg: elevation });
  const overlay = read('Sources/OfflineOverlay/overlay.js').toString();
  const embedded = overlay.match(/^const ChartData=(\{.*\});$/m);
  assert.ok(embedded, 'offline overlay contains the embedded chart');
  assert.deepEqual(JSON.parse(embedded[1]), chart, 'offline overlay and native projection use the same chart metadata and data');

  const vec = (source, pattern) => {
    const m = source.match(pattern);
    assert.ok(m, 'projection vector exists');
    return m[1].split(',').map(Number);
  };
  const near = (actual, expected) => actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-7));
  const theta = (yaw - 90) * Math.PI / 180, el = elevation * Math.PI / 180;
  const right = [-Math.sin(theta), Math.cos(theta), 0];
  const forward = [Math.cos(theta) * Math.cos(el), Math.sin(theta) * Math.cos(el), Math.sin(el)];
  near(vec(shader, /constant float3 rightC=float3\(([^)]+)\)/), right);
  near(vec(shader, /constant float3 forwardC=float3\(([^)]+)\)/), forward);
  near(vec(geometry, /let right = SIMD3<Float>\(([^)]+)\)/), right);
  near(vec(geometry, /let forward = SIMD3<Float>\(([^)]+)\)/), forward);

  const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
  assert.equal(sha(Buffer.from(shader)), metadata.sourceSHA256, 'Metal source matches compiled-library metadata');
  assert.equal(sha(read('Sources/MetalLibrary/adopted-surface.metallib')), metadata.librarySHA256, 'compiled Metal library matches metadata');
});
