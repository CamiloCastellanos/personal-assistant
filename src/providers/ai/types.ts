export interface JSONSchemaProperty {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object';
  description?: string;
  enum?: string[];
  items?: JSONSchemaProperty;
  properties?: Record<string, JSONSchemaProperty>;
  required?: string[];
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, JSONSchemaProperty>;
    required?: string[];
  };
}

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  /**
   * Provider-specific metadata preserved across multi-turn tool loops (e.g. thought signatures).
   * Metadatos propios del proveedor preservados entre turnos de herramientas (ej. firmas de pensamiento).
   */
  rawMeta?: Record<string, unknown>;
}

export interface AIMessage {
  role: 'user' | 'assistant' | 'tool';
  content?: string;
  audio?: {
    mimeType: string;
    base64: string;
  };
  toolCalls?: ToolCall[];
  toolResult?: {
    id: string;
    name: string;
    result: unknown;
  };
}

export interface AIResponse {
  text: string;
  toolCalls: ToolCall[];
}

export interface AIProvider {
  readonly name: string;
  generate(input: {
    systemPrompt: string;
    messages: AIMessage[];
    tools: ToolDefinition[];
  }): Promise<AIResponse>;
}
