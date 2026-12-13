import type { AppConfig } from '../../config/env.js';
import { GeminiProvider } from './gemini.js';
import type { AIProvider } from './types.js';

/**
 * Instantiates the configured AI provider. Add new adapters (e.g. Groq, Ollama) here.
 * Instancia el proveedor de IA configurado. Agrega aquí nuevos adaptadores (ej. Groq, Ollama).
 */
export function createAIProvider(config: AppConfig): AIProvider {
  switch (config.aiProvider) {
    case 'gemini':
      return new GeminiProvider(config.geminiApiKey, config.geminiModel);
  }
}
