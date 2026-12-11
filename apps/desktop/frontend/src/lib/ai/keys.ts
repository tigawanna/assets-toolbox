import type { AiProviderId } from "./providers";

/**
 * Key management goes to Go, which keeps keys in the OS keychain. The page can
 * only learn whether a provider has a key, never the key itself.
 */
export type SavedKeys = Record<AiProviderId, boolean>;

async function call<T>(input: string, init?: RequestInit): Promise<T> {
  const response = await fetch(input, {
    ...init,
    headers: { "Content-Type": "application/json" },
  });
  const body = (await response.json().catch(() => null)) as
    | (T & { error?: { message?: string } })
    | null;
  if (!response.ok) {
    throw new Error(body?.error?.message ?? `Request failed (${response.status})`);
  }
  return body as T;
}

export async function listSavedKeys(): Promise<SavedKeys> {
  const { providers } = await call<{ providers: Partial<SavedKeys> }>("/api/ai/keys");
  return { openrouter: Boolean(providers.openrouter), gemini: Boolean(providers.gemini) };
}

/** Go checks the key with the provider before saving it. */
export async function saveKey(provider: AiProviderId, key: string): Promise<void> {
  await call("/api/ai/keys", { method: "PUT", body: JSON.stringify({ provider, key }) });
}

export async function removeKey(provider: AiProviderId): Promise<void> {
  await call(`/api/ai/keys?provider=${encodeURIComponent(provider)}`, { method: "DELETE" });
}
