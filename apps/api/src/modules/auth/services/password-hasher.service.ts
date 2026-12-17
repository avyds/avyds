import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

/**
 * Argon2id hash of a fixed throwaway string, generated with the same
 * parameters as hash(). It belongs to no account: login verifies against it
 * when the email is unknown so that the branch pays the same work (and
 * response time) as a wrong-password attempt and cannot be used to enumerate
 * registered addresses (issue #70). The result of that verify is discarded.
 */
const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$kDc4H5HJsBVwpk0tZyGxtg$BM3VnmutCXAqZZEqpXbFVg8rS5poILODsbqGYFVY8NE';

@Injectable()
export class PasswordHasher {
  hash(password: string): Promise<string> {
    return argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
  }

  async verify(hash: string, password: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false;
    }
  }

  /**
   * Consumes the same Argon2id work as a real verify without depending on any
   * account. Call it on branches that must not reveal whether a user exists.
   */
  async verifyDummy(password: string): Promise<void> {
    await this.verify(DUMMY_PASSWORD_HASH, password);
  }
}
