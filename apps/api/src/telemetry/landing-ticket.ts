import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

// Only the parent page receives this short-lived measurement ticket.
export function landingTickets(secret: string, now: () => number) {
  function sign(slug: string, value: string) {
    return createHmac('sha256', secret)
      .update('landing-view:v1\0' + slug + '\0' + value)
      .digest('base64url');
  }
  return {
    issue(slug: string) {
      const value = now() + '.' + randomUUID();
      return value + '.' + sign(slug, value);
    },
    verify(slug: string, ticket: string) {
      const match = /^(\d{1,15})\.([0-9a-f-]{36})\.([\w-]{43})$/.exec(ticket);
      if (!match) return null;
      const [, stamp, id, mac] = match;
      const issued = Number(stamp);
      const at = now();
      if (issued > at + 5000 || at - issued >= 30 * 60_000) return null;
      const expected = sign(slug, stamp + '.' + id);
      if (!timingSafeEqual(Buffer.from(expected), Buffer.from(mac!))) return null;
      return { id: id!, issued, at };
    },
  };
}
