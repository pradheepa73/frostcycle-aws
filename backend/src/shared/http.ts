import type { APIGatewayProxyResult } from 'aws-lambda';

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const baseHeaders = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

export function json(status: number, body: unknown): APIGatewayProxyResult {
  return { statusCode: status, headers: baseHeaders, body: JSON.stringify(body) };
}

export function errorResponse(e: unknown): APIGatewayProxyResult {
  if (e instanceof HttpError) return json(e.status, { error: e.code, message: e.message, ...e.extra });
  // Never leak internals; details go to the log (which holds no tokens, signatures or keys).
  console.error('unhandled', e instanceof Error ? e.name : typeof e, e instanceof Error ? e.message : '');
  return json(500, { error: 'INTERNAL', message: 'internal error' });
}

export const MAX_BODY_BYTES = 32 * 1024;

export function parseJsonBody(raw: string | null, isBase64: boolean | undefined): unknown {
  if (raw === null || raw === '') return {};
  const text = isBase64 ? Buffer.from(raw, 'base64').toString('utf8') : raw;
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) throw new HttpError(413, 'TOO_LARGE', 'request body too large');
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'BAD_JSON', 'request body is not valid JSON');
  }
}
