import { readFileSync } from 'fs';

/**
 * The secret the API and n8n share. On the server it is generated there and
 * mounted as a file (N8N_GATEWAY_KEY_FILE); locally it is N8N_GATEWAY_KEY.
 * Read when needed, so it doesn't matter which container started first.
 */
export function gatewayKey(): string | undefined {
  const file = process.env.N8N_GATEWAY_KEY_FILE;
  if (!file) return process.env.N8N_GATEWAY_KEY;
  try {
    return readFileSync(file, 'utf8').trim() || undefined;
  } catch {
    return undefined;
  }
}
