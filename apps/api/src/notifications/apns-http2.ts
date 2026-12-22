// HTTP/2 transport for APNs: one session per origin, short request timeout.

import { connect, type ClientHttp2Session } from 'node:http2';
import type { ApnsRequest, ApnsResponse } from './apns-push.js';

export const APNS_REQUEST_TIMEOUT_MS = 10_000;

const sessions = new Map<string, ClientHttp2Session>();

function sessionFor(origin: string): ClientHttp2Session {
  const existing = sessions.get(origin);
  if (existing && !existing.closed && !existing.destroyed) return existing;
  const session = connect(origin);
  // A dead session is dropped so the next send reconnects.
  const forget = () => {
    if (sessions.get(origin) === session) sessions.delete(origin);
  };
  session.on('error', forget);
  session.on('close', forget);
  session.on('goaway', forget);
  session.unref();
  sessions.set(origin, session);
  return session;
}

export function http2ApnsTransport(request: ApnsRequest): Promise<ApnsResponse> {
  return new Promise((resolve, reject) => {
    let session: ClientHttp2Session;
    try {
      session = sessionFor(request.origin);
    } catch (err) {
      reject(err);
      return;
    }
    const stream = session.request({
      ':method': 'POST',
      ':path': request.path,
      'content-type': 'application/json',
      ...request.headers,
    });
    let status = 0;
    let body = '';
    stream.setEncoding('utf8');
    stream.setTimeout(APNS_REQUEST_TIMEOUT_MS, () => stream.close());
    stream.on('response', (headers) => {
      status = Number(headers[':status'] ?? 0);
    });
    stream.on('data', (chunk: string) => {
      body += chunk;
    });
    stream.on('end', () => (status ? resolve({ status, body }) : reject(new Error('APNs stream closed'))));
    stream.on('close', () => {
      if (!status) reject(new Error('APNs request timed out'));
    });
    stream.on('error', reject);
    stream.end(request.body);
  });
}
