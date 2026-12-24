import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { compileSchema } from '../scripts/lib/json-schema.mjs';
import { ROOT } from './helpers.mjs';

test('validates types, required, enums and additionalProperties', () => {
  const validate = compileSchema({
    type: 'object',
    additionalProperties: false,
    required: ['name', 'kind'],
    properties: {
      name: { type: 'string', minLength: 1 },
      kind: { enum: ['a', 'b'] },
      count: { type: 'integer', minimum: 0 },
    },
  });
  assert.deepEqual(validate({ name: 'x', kind: 'a', count: 2 }), []);
  const errors = validate({ name: '', kind: 'c', count: -1.5, extra: true });
  assert.ok(errors.some((e) => e.includes('/name') && e.includes('shorter')));
  assert.ok(errors.some((e) => e.includes('/kind') && e.includes('one of')));
  assert.ok(errors.some((e) => e.includes('/count') && e.includes('integer')));
  assert.ok(errors.some((e) => e.includes('unknown property "extra"')));
  assert.ok(validate({}).some((e) => e.includes('missing required property "name"')));
});

test('supports $ref, oneOf, nullable types, propertyNames and formats', () => {
  const validate = compileSchema({
    type: 'object',
    properties: {
      when: { type: ['string', 'null'], format: 'date-time' },
      map: { type: 'object', propertyNames: { $ref: '#/$defs/id' }, additionalProperties: { $ref: '#/$defs/id' } },
      src: { oneOf: [{ type: 'null' }, { type: 'object', required: ['url'], properties: { url: { type: 'string', format: 'uri' } } }] },
    },
    $defs: { id: { type: 'string', pattern: '^[a-z]+$' } },
  });
  assert.deepEqual(validate({ when: null, map: { abc: 'def' }, src: null }), []);
  assert.deepEqual(validate({ when: '2026-01-02T03:04:05.000Z', src: { url: 'https://example.com' } }), []);
  const errors = validate({ when: 'yesterday', map: { Bad: 'ok', ok: 'X' }, src: { url: 'not a url' } });
  assert.ok(errors.some((e) => e.includes('/when') && e.includes('date-time')));
  assert.ok(errors.some((e) => e.includes('property name "Bad"')));
  assert.ok(errors.some((e) => e.includes('/map/ok')));
  assert.ok(errors.some((e) => e.includes('/src/url') && e.includes('uri')), 'oneOf reports the errors of the only branch of the right type');
  assert.ok(compileSchema({ oneOf: [{ type: 'string' }, { type: 'integer' }] })(1.5).some((e) => e.includes('exactly one')));
});

test('rejects schemas that use keywords outside the supported subset', () => {
  assert.throws(() => compileSchema({ type: 'object', if: { type: 'object' } }), /Unsupported JSON Schema keyword "if"/);
  assert.throws(() => compileSchema({ properties: { a: { dependentRequired: {} } } }), /dependentRequired/);
  assert.throws(() => compileSchema({ $ref: 'https://example.com/x.json' }), /local/);
});

test('every bundled schema stays inside the supported subset', () => {
  const dir = path.join(ROOT, 'schemas');
  const files = fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.schema.json'));
  assert.ok(files.length >= 7, `found ${files.join(', ')}`);
  for (const file of files) {
    const schema = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    assert.doesNotThrow(() => compileSchema(schema), file);
  }
});
