// The same tools in the shape that each model API expects, for agents that do not speak MCP.
export const FORMATS = {
  mcp: (tools) => tools,
  openai: (tools) => tools.map(({ name, description, inputSchema }) => ({ type: "function", function: { name, description: describe(description), parameters: inputSchema } })),
  "openai-responses": (tools) => tools.map(({ name, description, inputSchema }) => ({ type: "function", name, description: describe(description), parameters: inputSchema })),
  anthropic: (tools) => tools.map(({ name, description, inputSchema }) => ({ name, description, input_schema: inputSchema })),
  gemini: (tools) => [{ functionDeclarations: tools.map(({ name, description, inputSchema }) => ({ name, description, parametersJsonSchema: inputSchema })) }],
  // For a model without tool calling: put this in the prompt and run the JSON it answers with.
  prompt: (tools) => [
    "You can use the tools below. To use one, answer with a single JSON object and nothing else:",
    '{"tool": "<name>", "arguments": { ... }}',
    "",
    ...tools.map(({ name, description, inputSchema }) => `${name}: ${description}\narguments: ${JSON.stringify(inputSchema)}\n`),
  ].join("\n"),
};

const describe = (value) => (value.length > 1024 ? value.slice(0, 1021) + "..." : value);
