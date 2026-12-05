export const GRAPH_API_BASE = 'https://graph.facebook.com/v26.0';
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
export const VIDEO_MIME_TYPE = 'video/mp4';
export const DRIVE_FILE_ID_PATTERN = /^[A-Za-z0-9_-]{10,200}$/;

export const MAX_RETRIES = 3;
export const STALE_LOCK_MS = 10 * 60 * 1000;
export const POLL_INTERVAL_MS = 5000;
export const MAX_POLL_ATTEMPTS = 30;
export const GRAPH_TIMEOUT_MS = 30_000;

export const MAX_CAPTION_LENGTH = 2200;
/** Keeps a worst-case Cyrillic batch inside the 256kb JSON body limit. */
export const MAX_BULK_ITEMS = 50;

/** Paths fixed by the cron service and by Meta's fetcher; they are served without the `api/v1` prefix. */
export const UNVERSIONED_REEL_ROUTES = [
  'api/media/drive/:fileId',
  'api/reels/drive-files',
  'api/reels/schedule',
  'api/reels/bulk-schedule',
  'api/cron/publish-reels',
];
