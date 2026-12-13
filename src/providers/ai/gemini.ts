import type {
  AIMessage,
  AIProvider,
  AIResponse,
  JSONSchemaProperty,
  ToolCall,
  ToolDefinition,
} from './types.js';

interface GeminiPart {
  text?: string;
  inlineData?: {
    mimeType: string;
    data: string;
  };
  functionCall?: {
    name: string;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    name: string;
    response: {
      result: unknown;
    };
  };
  [key: string]: unknown;
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

function toGeminiSchema(prop: JSONSchemaProperty): Record<string, unknown> {
  const schema: Record<string, unknown> = {
    type: prop.type.toUpperCase(),
  };
  if (prop.description) schema.description = prop.description;
  if (prop.enum) schema.enum = prop.enum;
  if (prop.items) schema.items = toGeminiSchema(prop.items);
  if (prop.properties) {
    const mapped: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(prop.properties)) {
      mapped[key] = toGeminiSchema(val);
    }
    schema.properties = mapped;
  }
  if (prop.required) schema.required = prop.required;
  return schema;
}

function toGeminiContents(messages: AIMessage[]): GeminiContent[] {
  const contents: GeminiContent[] = [];

  for (const msg of messages) {
    if (msg.role === 'user') {
      const parts: GeminiPart[] = [];
      if (msg.audio) {
        parts.push({
          inlineData: {
            mimeType: msg.audio.mimeType,
            data: msg.audio.base64,
          },
        });
      }
      if (msg.content) {
        parts.push({ text: msg.content });
      }
      if (parts.length > 0) {
        contents.push({ role: 'user', parts });
      }
      continue;
    }

    if (msg.role === 'assistant') {
      const parts: GeminiPart[] = [];
      if (msg.content) {
        parts.push({ text: msg.content });
      }
      if (msg.toolCalls) {
        for (const tc of msg.toolCalls) {
          parts.push({
            ...(tc.rawMeta ?? {}),
            functionCall: {
              name: tc.name,
              args: tc.args,
            },
          });
        }
      }
      if (parts.length > 0) {
        contents.push({ role: 'model', parts });
      }
      continue;
    }

    if (msg.role === 'tool' && msg.toolResult) {
      const part: GeminiPart = {
        functionResponse: {
          name: msg.toolResult.name,
          response: {
            result: msg.toolResult.result,
          },
        },
      };
      // Group consecutive tool responses into one user turn as required by Gemini REST API.
      // Agrupa respuestas consecutivas de herramientas en un solo turno user según exige la API REST de Gemini.
      const prev = contents.at(-1);
      if (prev && prev.role === 'user' && prev.parts.every((p) => p.functionResponse !== undefined)) {
        prev.parts.push(part);
      } else {
        contents.push({ role: 'user', parts: [part] });
      }
    }
  }

  return contents;
}

/**
 * Google Gemini REST API adapter supporting text, inline audio, and function calling.
 * Adaptador de la API REST de Google Gemini con soporte para texto, audio inline y llamadas a funciones.
 */
export class GeminiProvider implements AIProvider {
  readonly name = 'gemini';

  constructor(
    private readonly apiKey: string,
    private readonly model: string,
  ) {}

  async generate(input: {
    systemPrompt: string;
    messages: AIMessage[];
    tools: ToolDefinition[];
  }): Promise<AIResponse> {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;

    const body: Record<string, unknown> = {
      systemInstruction: {
        parts: [{ text: input.systemPrompt }],
      },
      contents: toGeminiContents(input.messages),
      generationConfig: {
        temperature: 0.3,
      },
    };

    if (input.tools.length > 0) {
      body.tools = [
        {
          functionDeclarations: input.tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            parameters: toGeminiSchema(tool.parameters),
          })),
        },
      ];
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': this.apiKey,
      },
      body: JSON.stringify(body),
    });

    const data = (await res.json()) as GeminiGenerateContentResponse;
    if (!res.ok || data.error) {
      const message = data.error?.message ?? `HTTP ${res.status}`;
      throw new Error(`Gemini API error: ${message}`);
    }

    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const textChunks: string[] = [];
    const toolCalls: ToolCall[] = [];

    for (const part of parts) {
      if (typeof part.text === 'string' && part.text.trim().length > 0) {
        textChunks.push(part.text);
      }
      if (part.functionCall) {
        const { functionCall, ...rest } = part;
        toolCalls.push({
          id: crypto.randomUUID(),
          name: functionCall.name,
          args: functionCall.args ?? {},
          rawMeta: Object.keys(rest).length > 0 ? rest : undefined,
        });
      }
    }

    return {
      text: textChunks.join('\n').trim(),
      toolCalls,
    };
  }
}
