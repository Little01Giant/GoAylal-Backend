import { CanActivate, ExecutionContext, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { extractBearerToken } from '../../auth/guards/bearer-token.js';

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

@Injectable()
export class CronSecretGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    if (this.configService.get<boolean>('reels.enabled') !== true) {
      throw new ServiceUnavailableException('Reels нийтлэх тохиргоо хийгдээгүй байна.');
    }
    const token = extractBearerToken(context.switchToHttp().getRequest<Request>());
    const secret = this.configService.getOrThrow<string>('reels.cronSecret');
    if (!token || !timingSafeEqual(digest(token), digest(secret))) {
      throw new UnauthorizedException('Cron нууц түлхүүр буруу байна.');
    }
    return true;
  }
}
