import {
  isApiKeyExpired,
  type ProjectApiKey,
} from "../../domain/entities/project-api-key";
import type { ProjectApiKeyRepository } from "../../domain/repositories/project-api-key-repository";
import { hashApiKey } from "../services/api-key-hasher";

const API_KEY_FORMAT = /^sk_[0-9a-f]{64}$/;

/** null for anything that is not a usable (issued, unrevoked, unexpired) key. */
export async function authenticateProjectApiKey(
  repository: ProjectApiKeyRepository,
  rawKey: string,
): Promise<ProjectApiKey | null> {
  if (!API_KEY_FORMAT.test(rawKey)) return null;
  const found = await repository.findByHash(await hashApiKey(rawKey));
  if (found.isErr() || !found.value) return null;
  return isApiKeyExpired(found.value, new Date()) ? null : found.value;
}
