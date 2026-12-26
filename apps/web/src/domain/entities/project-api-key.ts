export const API_KEY_SCOPES = [
  "cli",
  "story:write",
  "story:read",
  "artifact:write",
  "artifact:read",
] as const;

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export const API_KEY_EXPIRY_DAYS = [30, 90, 365] as const;

export type ApiKeyExpiryDays = (typeof API_KEY_EXPIRY_DAYS)[number];

export const DEFAULT_API_KEY_EXPIRY_DAYS: ApiKeyExpiryDays = 90;

export type ProjectApiKey = {
  __typename: "ProjectApiKey";
  id: string;
  projectId: string;
  name: string;
  keyPrefix: string;
  scopes: ApiKeyScope[];
  ownerUserId: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  /** null only for keys issued before expiry became required. */
  expiresAt: string | null;
};

export function isValidApiKeyExpiryDays(
  value: unknown,
): value is ApiKeyExpiryDays {
  return (API_KEY_EXPIRY_DAYS as readonly unknown[]).includes(value);
}

export function apiKeyExpiresAt(days: ApiKeyExpiryDays, now: Date): string {
  return new Date(now.getTime() + days * 86_400_000).toISOString();
}

/** An unreadable expiry counts as expired. */
export function isApiKeyExpired(
  apiKey: Pick<ProjectApiKey, "expiresAt">,
  now: Date,
): boolean {
  // A response without the field (an older server) is a key with no expiry.
  if (apiKey.expiresAt == null) return false;
  return !(Date.parse(apiKey.expiresAt) > now.getTime());
}

export function isValidApiKeyScope(value: unknown): value is ApiKeyScope {
  return (
    typeof value === "string" &&
    (API_KEY_SCOPES as readonly string[]).includes(value)
  );
}
