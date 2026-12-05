import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { setTimeout as sleep } from 'node:timers/promises';
import { GRAPH_API_BASE, GRAPH_TIMEOUT_MS, MAX_POLL_ATTEMPTS, POLL_INTERVAL_MS } from './reels.constants.js';

export type ContainerStatusCode = 'IN_PROGRESS' | 'FINISHED' | 'PUBLISHED' | 'ERROR' | 'EXPIRED';

export interface ContainerStatus {
  readonly statusCode: ContainerStatusCode;
  readonly detail: string;
}

interface GraphResponse {
  readonly id?: string;
  readonly status_code?: ContainerStatusCode;
  readonly status?: string;
  readonly error?: { message?: string; code?: number; error_subcode?: number; error_user_msg?: string };
}

/** Meta Graph API client for publishing Reels. The access token is never put in a log or error message. */
@Injectable()
export class InstagramPublisherService {
  constructor(private readonly configService: ConfigService) {}

  async createContainer(driveFileId: string, caption: string): Promise<string> {
    const publicBaseUrl = this.configService.getOrThrow<string>('reels.publicBaseUrl');
    const body = await this.post(`${this.businessId()}/media`, {
      media_type: 'REELS',
      video_url: `${publicBaseUrl}/api/media/drive/${driveFileId}`,
      caption,
      share_to_feed: true,
    });
    return this.requireId(body, 'media');
  }

  async getContainerStatus(creationId: string): Promise<ContainerStatus> {
    const query = new URLSearchParams({ fields: 'status_code,status', access_token: this.token() });
    const body = await this.request(`${encodeURIComponent(creationId)}?${query.toString()}`, { method: 'GET' });
    return { statusCode: body.status_code ?? 'IN_PROGRESS', detail: body.status ?? '' };
  }

  /** Resolves once Meta has processed the video; throws on ERROR, EXPIRED or after the last attempt. */
  async waitUntilFinished(creationId: string): Promise<void> {
    for (let attempt = 1; attempt <= MAX_POLL_ATTEMPTS; attempt += 1) {
      await sleep(POLL_INTERVAL_MS);
      const { statusCode, detail } = await this.getContainerStatus(creationId);
      if (statusCode === 'FINISHED') {
        return;
      }
      if (statusCode === 'ERROR' || statusCode === 'EXPIRED') {
        throw new Error(`Instagram container ${creationId} ${statusCode}: ${detail || 'no details from Meta'}`);
      }
    }
    throw new Error(`Instagram container ${creationId} was not FINISHED after ${MAX_POLL_ATTEMPTS} checks`);
  }

  async publishContainer(creationId: string): Promise<string> {
    const body = await this.post(`${this.businessId()}/media_publish`, { creation_id: creationId });
    return this.requireId(body, 'media_publish');
  }

  private businessId(): string {
    return this.configService.getOrThrow<string>('reels.igBusinessId');
  }

  private token(): string {
    return this.configService.getOrThrow<string>('reels.pageAccessToken');
  }

  private post(path: string, payload: Record<string, string | boolean>): Promise<GraphResponse> {
    return this.request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, access_token: this.token() }),
    });
  }

  private requireId(body: GraphResponse, endpoint: string): string {
    if (!body.id) {
      throw new Error(`Instagram ${endpoint} returned no id`);
    }
    return body.id;
  }

  private async request(path: string, init: RequestInit): Promise<GraphResponse> {
    const response = await fetch(`${GRAPH_API_BASE}/${path}`, { ...init, signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS) });
    const body = (await response.json().catch(() => ({}))) as GraphResponse;
    if (!response.ok || body.error) {
      const error = body.error ?? {};
      const detail = [error.message, error.error_user_msg].filter(Boolean).join(' - ') || 'unknown error';
      const message = `Instagram API ${response.status} (code ${error.code ?? '?'}/${error.error_subcode ?? '?'}): ${detail}`;
      throw new Error(message.replaceAll(this.token(), '[token]'));
    }
    return body;
  }
}
