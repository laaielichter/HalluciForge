// Small JSON Schema builders plus one validator, shared by the reality-check tools.
// The advertised schema is the runtime contract: a request that matches the schema is accepted,
// and an error names the exact path, so an agent can repair its call without guessing.

export const text = (maxLength = 2000, description) => clean({ type: "string", minLength: 1, maxLength, description });
export const id = (description) => clean({ type: "string", minLength: 1, maxLength: 100, pattern: "^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$", description });
export const choice = (values, description) => clean({ type: "string", enum: values, description });
export const bool = (description) => clean({ type: "boolean", description });
export const integer = (minimum, maximum, description) => clean({ type: "integer", minimum, maximum, description });
export const number = (minimum, maximum, description) => clean({ type: "number", minimum, maximum, description });
export const list = (items, minItems, maxItems, description) => clean({ type: "array", items, minItems, maxItems, description });
export const object = (properties, required = Object.keys(properties), description) =>
  clean({ type: "object", properties, required, additionalProperties: false, description });
// Free-form JSON object, for example the arguments of a tool call or an input schema under test.
export const json = (description) => clean({ type: "object", description });

function clean(schema) {
  for (const key of Object.keys(schema)) if (schema[key] === undefined) delete schema[key];
  return schema;
}

const show = (value) => {
  const out = JSON.stringify(value);
  return out === undefined ? String(value) : out.length > 60 ? out.slice(0, 57) + "..." : out;
};

export function validate(value, schema, path = "arguments") {
  const bad = (expected) => {
    throw new Error(`Invalid ${path}: expected ${expected}, got ${show(value)}`);
  };
  if (schema.type === undefined && !schema.enum) {
    if (value === undefined) bad("a JSON value");
    return;
  }
  if (schema.enum && !schema.enum.includes(value)) bad(`one of ${schema.enum.join(", ")}`);
  switch (schema.type) {
    case "string":
      if (typeof value !== "string") bad("a string");
      if (schema.minLength && !value.trim()) bad("a non-blank string");
      if (schema.maxLength !== undefined && value.length > schema.maxLength)
        throw new Error(`Invalid ${path}: ${value.length} characters, at most ${schema.maxLength} allowed`);
      if (schema.pattern && !new RegExp(schema.pattern).test(value)) bad(`text matching ${schema.pattern}`);
      return;
    case "integer":
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) bad(`a ${schema.type}`);
      if (schema.type === "integer" && !Number.isInteger(value)) bad("an integer");
      if (schema.minimum !== undefined && value < schema.minimum) bad(`at least ${schema.minimum}`);
      if (schema.maximum !== undefined && value > schema.maximum) bad(`at most ${schema.maximum}`);
      return;
    case "boolean":
      if (typeof value !== "boolean") bad("true or false");
      return;
    case "array":
      if (!Array.isArray(value)) bad("an array");
      if (value.length < (schema.minItems ?? 0) || value.length > (schema.maxItems ?? Infinity))
        throw new Error(`Invalid ${path}: ${value.length} items, allowed ${schema.minItems ?? 0} to ${schema.maxItems}`);
      for (let i = 0; i < value.length; i += 1) validate(value[i], schema.items, `${path}[${i}]`);
      return;
    case "object":
      if (value === null || typeof value !== "object" || Array.isArray(value)) bad("an object");
      if (!schema.properties) return;
      for (const key of schema.required ?? []) if (!Object.hasOwn(value, key)) throw new Error(`Invalid ${path}: missing required field "${key}"`);
      for (const key of Object.keys(value)) {
        if (!Object.hasOwn(schema.properties, key))
          throw new Error(`Invalid ${path}: unknown field "${key}"; allowed: ${Object.keys(schema.properties).join(", ")}`);
        validate(value[key], schema.properties[key], `${path}.${key}`);
      }
      return;
    default:
      throw new Error(`Unsupported schema at ${path}`);
  }
}

export function assertUnique(items, label, key = "id") {
  const seen = new Set();
  for (const item of items) {
    const value = item[key];
    if (seen.has(value)) throw new Error(`Duplicate ${label} ${key} "${value}"`);
    seen.add(value);
  }
}
