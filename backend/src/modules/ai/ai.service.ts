import { env } from '../../config/env.js';
import { AiError, type AiProvider, type GenerateJsonRequest, type GenerateJsonResult } from './ai.types.js';
import { anthropicProvider } from './providers/anthropic.provider.js';
import { geminiProvider } from './providers/gemini.provider.js';
import { openaiProvider } from './providers/openai.provider.js';

const providers: Record<AiProvider['id'], AiProvider> = {
  anthropic: anthropicProvider,
  openai: openaiProvider,
  gemini: geminiProvider,
};

export function activeProvider(): AiProvider {
  return providers[env.AI_PROVIDER];
}

export function activeModel(): string {
  return env.AI_MODEL ?? activeProvider().defaultModel;
}

export function aiStatus() {
  const provider = activeProvider();
  return {
    provider: provider.id,
    providerLabel: provider.label,
    model: activeModel(),
    configured: provider.isConfigured(),
    credentialEnv: provider.credentialEnv,
    available: Object.values(providers).map((p) => ({
      id: p.id,
      label: p.label,
      defaultModel: p.defaultModel,
      credentialEnv: p.credentialEnv,
      configured: p.isConfigured(),
    })),
  };
}

/** Calls the configured provider. Throws AiError (never returns placeholder output). */
export async function generateJson(req: GenerateJsonRequest): Promise<GenerateJsonResult & { durationMs: number }> {
  const provider = activeProvider();
  if (!provider.isConfigured()) {
    throw new AiError(
      `No AI provider configured. Set ${provider.credentialEnv} in backend/.env (AI_PROVIDER=${provider.id}) and restart the server.`,
      'not_configured',
    );
  }
  const started = Date.now();
  const result = await provider.generateJson(req, activeModel());
  return { ...result, durationMs: Date.now() - started };
}
