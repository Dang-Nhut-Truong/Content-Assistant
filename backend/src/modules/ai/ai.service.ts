import { env } from '../../config/env.js';
import { AiError, type AiProvider, type GenerateJsonRequest, type GenerateJsonResult } from './ai.types.js';
import { anthropicProvider } from './providers/anthropic.provider.js';
import { customProvider, groqProvider, mistralProvider, openrouterProvider } from './providers/compatible.provider.js';
import { geminiProvider } from './providers/gemini.provider.js';
import { openaiProvider } from './providers/openai.provider.js';

const providers: Record<AiProvider['id'], AiProvider> = {
  anthropic: anthropicProvider,
  openai: openaiProvider,
  gemini: geminiProvider,
  mistral: mistralProvider,
  groq: groqProvider,
  openrouter: openrouterProvider,
  custom: customProvider,
};

export type ProviderId = AiProvider['id'];
export const PROVIDER_IDS = Object.keys(providers) as ProviderId[];

const MODEL_ENV: Record<ProviderId, string | undefined> = {
  anthropic: env.ANTHROPIC_MODEL,
  openai: env.OPENAI_MODEL,
  gemini: env.GEMINI_MODEL,
  mistral: env.MISTRAL_MODEL,
  groq: env.GROQ_MODEL,
  openrouter: env.OPENROUTER_MODEL,
  custom: env.CUSTOM_MODEL,
};

/** Model used for a provider: its own *_MODEL, then AI_MODEL for the default provider, then the built-in default. */
export function modelFor(id: ProviderId): string {
  return MODEL_ENV[id] ?? (id === env.AI_PROVIDER ? env.AI_MODEL : undefined) ?? providers[id].defaultModel;
}

export function activeProvider(): AiProvider {
  return providers[env.AI_PROVIDER];
}

export function activeModel(): string {
  return modelFor(env.AI_PROVIDER);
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
      model: modelFor(p.id),
      credentialEnv: p.credentialEnv,
      configured: p.isConfigured(),
    })),
  };
}

/** Calls the configured provider. Throws AiError (never returns placeholder output). */
export async function generateJson(req: GenerateJsonRequest, providerId?: ProviderId): Promise<GenerateJsonResult & { durationMs: number }> {
  const provider = providerId ? providers[providerId] : activeProvider();
  if (!provider.isConfigured()) {
    throw new AiError(
      providerId
        ? `${provider.label} is not set up. Set ${provider.credentialEnv} in backend/.env and restart the server, or choose another translator.`
        : `No AI provider configured. Set ${provider.credentialEnv} in backend/.env (AI_PROVIDER=${provider.id}) and restart the server.`,
      'not_configured',
    );
  }
  const started = Date.now();
  const result = await provider.generateJson(req, modelFor(provider.id));
  return { ...result, durationMs: Date.now() - started };
}
