import type { ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Reflector } from '@nestjs/core';
import { RateLimitGuard } from './rate-limit.guard.js';

/** A guard with a cap of one request, and a way to call it as a given user from a given address. */
function setup(perUser: boolean) {
  const reflector = { getAllAndOverride: () => ({ limit: 1, windowMs: 60_000, perUser }) } as unknown as Reflector;
  const config = { get: () => true } as unknown as ConfigService;
  const guard = new RateLimitGuard(reflector, config);
  const handler = function route() {};
  return (ip: string, sub?: string) =>
    guard.canActivate({
      getHandler: () => handler,
      getClass: () => RateLimitGuard,
      switchToHttp: () => ({ getRequest: () => ({ ip, user: sub ? { sub } : undefined }) }),
    } as unknown as ExecutionContext);
}

describe('RateLimitGuard', () => {
  it('counts by address unless asked otherwise', () => {
    const call = setup(false);
    expect(call('1.1.1.1', 'a')).toBe(true);
    expect(() => call('1.1.1.1', 'b')).toThrow();
  });

  it('counts each signed-in user apart when they arrive from one address', () => {
    const call = setup(true);
    expect(call('1.1.1.1', 'a')).toBe(true);
    expect(call('1.1.1.1', 'b')).toBe(true);
    expect(() => call('2.2.2.2', 'a')).toThrow();
  });
});
