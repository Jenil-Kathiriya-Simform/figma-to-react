// Dependency-free validator for the subset of JSON Schema (2020-12) that the
// plugin's schemas use. Any keyword outside the subset makes compileSchema()
// throw, so a schema can never silently rely on an unsupported keyword.

const ANNOTATIONS = new Set([
  '$schema', '$id', '$comment', 'title', 'description', 'default', 'examples',
  'deprecated', 'readOnly', 'writeOnly',
]);

const ASSERTIONS = new Set([
  'type', 'enum', 'const', '$ref', '$defs',
  'minLength', 'maxLength', 'pattern', 'format',
  'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum',
  'items', 'minItems', 'maxItems', 'uniqueItems',
  'properties', 'required', 'additionalProperties', 'patternProperties',
  'propertyNames', 'minProperties', 'maxProperties',
  'allOf', 'anyOf', 'oneOf', 'not',
]);

const FORMATS = {
  'date-time': (v) =>
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(v) && !Number.isNaN(Date.parse(v)),
  uri: (v) => {
    try {
      new URL(v);
      return true;
    } catch {
      return false;
    }
  },
};

const regexCache = new Map();
function regex(pattern) {
  let re = regexCache.get(pattern);
  if (!re) {
    re = new RegExp(pattern, 'u');
    regexCache.set(pattern, re);
  }
  return re;
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function typeMatches(type, v) {
  switch (type) {
    case 'null': return v === null;
    case 'boolean': return typeof v === 'boolean';
    case 'string': return typeof v === 'string';
    case 'integer': return Number.isInteger(v);
    case 'number': return typeof v === 'number' && Number.isFinite(v);
    case 'array': return Array.isArray(v);
    case 'object': return isPlainObject(v);
    default: throw new Error(`Unknown type "${type}"`);
  }
}

function describe(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (Number.isInteger(v)) return 'integer';
  return typeof v;
}

function equal(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function pointer(path, key) {
  return `${path}/${String(key).replace(/~/g, '~0').replace(/\//g, '~1')}`;
}

function assertSubset(schema, at) {
  if (typeof schema === 'boolean') return;
  if (!isPlainObject(schema)) throw new Error(`Schema at ${at} must be an object or boolean`);
  for (const key of Object.keys(schema)) {
    if (!ANNOTATIONS.has(key) && !ASSERTIONS.has(key)) {
      throw new Error(`Unsupported JSON Schema keyword "${key}" at ${at}`);
    }
  }
  if (schema.format && !FORMATS[schema.format]) {
    throw new Error(`Unsupported format "${schema.format}" at ${at}`);
  }
  if (schema.$ref && !/^#\/\$defs\/[^/]+$/.test(schema.$ref)) {
    throw new Error(`Only local "#/$defs/<name>" refs are supported (at ${at})`);
  }
  for (const key of ['properties', 'patternProperties', '$defs']) {
    if (schema[key]) for (const [k, s] of Object.entries(schema[key])) assertSubset(s, `${at}/${key}/${k}`);
  }
  for (const key of ['items', 'additionalProperties', 'propertyNames', 'not']) {
    if (schema[key] !== undefined && typeof schema[key] !== 'boolean') assertSubset(schema[key], `${at}/${key}`);
  }
  for (const key of ['allOf', 'anyOf', 'oneOf']) {
    if (schema[key]) schema[key].forEach((s, i) => assertSubset(s, `${at}/${key}/${i}`));
  }
}

function check(schema, value, path, root, errors) {
  if (schema === true) return;
  if (schema === false) {
    errors.push(`${path || '/'}: no value is allowed here`);
    return;
  }

  if (schema.$ref) {
    const name = schema.$ref.slice('#/$defs/'.length);
    const target = root.$defs?.[name];
    if (!target) throw new Error(`Unresolved $ref ${schema.$ref}`);
    check(target, value, path, root, errors);
  }

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => typeMatches(t, value))) {
      errors.push(`${path || '/'}: expected ${types.join(' or ')}, got ${describe(value)}`);
      return;
    }
  }

  if (schema.enum && !schema.enum.some((e) => equal(e, value))) {
    errors.push(`${path || '/'}: must be one of ${schema.enum.map((e) => JSON.stringify(e)).join(', ')}`);
  }
  if ('const' in schema && !equal(schema.const, value)) {
    errors.push(`${path || '/'}: must equal ${JSON.stringify(schema.const)}`);
  }

  if (typeof value === 'string') {
    const len = [...value].length;
    if (schema.minLength !== undefined && len < schema.minLength) errors.push(`${path || '/'}: shorter than ${schema.minLength}`);
    if (schema.maxLength !== undefined && len > schema.maxLength) errors.push(`${path || '/'}: longer than ${schema.maxLength}`);
    if (schema.pattern && !regex(schema.pattern).test(value)) errors.push(`${path || '/'}: does not match ${schema.pattern}`);
    if (schema.format && !FORMATS[schema.format](value)) errors.push(`${path || '/'}: not a valid ${schema.format}`);
  }

  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path || '/'}: below minimum ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path || '/'}: above maximum ${schema.maximum}`);
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) errors.push(`${path || '/'}: must be > ${schema.exclusiveMinimum}`);
    if (schema.exclusiveMaximum !== undefined && value >= schema.exclusiveMaximum) errors.push(`${path || '/'}: must be < ${schema.exclusiveMaximum}`);
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path || '/'}: fewer than ${schema.minItems} items`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path || '/'}: more than ${schema.maxItems} items`);
    if (schema.uniqueItems) {
      const seen = new Set();
      value.forEach((item, i) => {
        const k = JSON.stringify(item);
        if (seen.has(k)) errors.push(`${pointer(path, i)}: duplicate item`);
        seen.add(k);
      });
    }
    if (schema.items !== undefined) value.forEach((item, i) => check(schema.items, item, pointer(path, i), root, errors));
  }

  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (schema.minProperties !== undefined && keys.length < schema.minProperties) errors.push(`${path || '/'}: fewer than ${schema.minProperties} properties`);
    if (schema.maxProperties !== undefined && keys.length > schema.maxProperties) errors.push(`${path || '/'}: more than ${schema.maxProperties} properties`);
    for (const req of schema.required ?? []) {
      if (!(req in value)) errors.push(`${path || '/'}: missing required property "${req}"`);
    }
    for (const key of keys) {
      const at = pointer(path, key);
      if (schema.propertyNames !== undefined) {
        const nameErrors = [];
        check(schema.propertyNames, key, at, root, nameErrors);
        if (nameErrors.length) errors.push(`${at}: property name "${key}" is not allowed`);
      }
      let matched = false;
      if (schema.properties && key in schema.properties) {
        matched = true;
        check(schema.properties[key], value[key], at, root, errors);
      }
      for (const [pattern, sub] of Object.entries(schema.patternProperties ?? {})) {
        if (regex(pattern).test(key)) {
          matched = true;
          check(sub, value[key], at, root, errors);
        }
      }
      if (!matched && schema.additionalProperties !== undefined) {
        if (schema.additionalProperties === false) errors.push(`${at}: unknown property "${key}"`);
        else check(schema.additionalProperties, value[key], at, root, errors);
      }
    }
  }

  if (schema.allOf) for (const sub of schema.allOf) check(sub, value, path, root, errors);
  if (schema.anyOf) {
    const ok = schema.anyOf.some((sub) => {
      const e = [];
      check(sub, value, path, root, e);
      return e.length === 0;
    });
    if (!ok) errors.push(`${path || '/'}: does not match any allowed shape`);
  }
  if (schema.oneOf) {
    const results = schema.oneOf.map((sub) => {
      const e = [];
      check(sub, value, path, root, e);
      return e;
    });
    const count = results.filter((e) => e.length === 0).length;
    if (count !== 1) {
      // When only one branch accepts the value's type, its errors say what is wrong.
      const typed = schema.oneOf
        .map((sub, i) => ({ sub, e: results[i] }))
        .filter(({ sub }) => sub.type === undefined || [].concat(sub.type).some((t) => typeMatches(t, value)));
      if (count === 0 && typed.length === 1) errors.push(...typed[0].e);
      else errors.push(`${path || '/'}: must match exactly one allowed shape (matched ${count})`);
    }
  }
  if (schema.not !== undefined) {
    const e = [];
    check(schema.not, value, path, root, e);
    if (e.length === 0) errors.push(`${path || '/'}: matches a disallowed shape`);
  }
}

/** Returns a function data => string[] of error messages (empty when valid). */
export function compileSchema(schema) {
  assertSubset(schema, '#');
  return (data) => {
    const errors = [];
    check(schema, data, '', schema, errors);
    return errors;
  };
}
