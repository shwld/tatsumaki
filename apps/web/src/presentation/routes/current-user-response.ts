import type { User } from "../../domain/entities/user";

export function toCurrentUserResponse(user: User) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName ?? user.email,
  };
}
