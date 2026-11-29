import argon2 from "argon2";
import type { PasswordHasher } from "../domain/operations.ports";

export class Argon2PasswordHasher implements PasswordHasher {
  hash(password: string) {
    return argon2.hash(password);
  }
}
