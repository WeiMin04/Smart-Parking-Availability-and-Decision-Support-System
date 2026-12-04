// Minimal validator for the OpenAPI 3.0 schema subset used in spec.js: type, nullable, enum,
// required, properties, items, additionalProperties (schema form), allOf and local $ref.
// Unknown properties are allowed, matching the spec (no additionalProperties: false).
export function validate(spec, schema, value, at = '$', errors = []) {
  if (schema.$ref) return validate(spec, resolve(spec, schema.$ref), value, at, errors);
  if (value === null) {
    if (!schema.nullable && schema.type) errors.push(`${at}: null is not allowed`);
    return errors;
  }
  if (schema.allOf) for (const part of schema.allOf) validate(spec, part, value, at, errors);
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${at}: ${JSON.stringify(value)} is not one of ${JSON.stringify(schema.enum)}`);
  switch (schema.type) {
    case 'object':
      if (typeof value !== 'object' || Array.isArray(value)) { errors.push(`${at}: expected object`); break; }
      for (const key of schema.required || []) if (!(key in value)) errors.push(`${at}: missing required "${key}"`);
      for (const [key, child] of Object.entries(schema.properties || {})) if (key in value && value[key] !== undefined) validate(spec, child, value[key], `${at}.${key}`, errors);
      if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        for (const [key, child] of Object.entries(value)) if (!schema.properties?.[key]) validate(spec, schema.additionalProperties, child, `${at}.${key}`, errors);
      }
      break;
    case 'array':
      if (!Array.isArray(value)) { errors.push(`${at}: expected array`); break; }
      value.forEach((item, index) => validate(spec, schema.items || {}, item, `${at}[${index}]`, errors));
      break;
    case 'integer':
      if (!Number.isInteger(value)) errors.push(`${at}: expected integer, got ${JSON.stringify(value)}`);
      break;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) errors.push(`${at}: expected number, got ${JSON.stringify(value)}`);
      break;
    case 'string':
      if (typeof value !== 'string') errors.push(`${at}: expected string, got ${JSON.stringify(value)}`);
      break;
    case 'boolean':
      if (typeof value !== 'boolean') errors.push(`${at}: expected boolean, got ${JSON.stringify(value)}`);
      break;
    default:
  }
  return errors;
}

function resolve(spec, pointer) {
  const name = pointer.replace('#/components/schemas/', '');
  const schema = spec.components.schemas[name];
  if (!schema) throw new Error(`Unknown schema ${pointer}`);
  return schema;
}

export function responseSchema(spec, method, path, status) {
  const operation = spec.paths[path]?.[method.toLowerCase()];
  if (!operation) throw new Error(`${method} ${path} is not documented`);
  const response = operation.responses[status];
  if (!response) throw new Error(`${method} ${path} does not document status ${status}`);
  return response.content?.['application/json']?.schema || null;
}
