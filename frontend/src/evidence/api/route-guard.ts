import 'server-only';

import { error, internal, checkHost } from './http';
import { MAX_DECISIONS, CapacityExceeded, ServiceUnavailable } from './service';

type Handler<C> = (req: Request, ctx: C) => Promise<Response>;

/** Wraps a route: unknown host → 421; dataset missing → 503; too many decisions → 429; anything else → opaque 500 (logged server-side). */
export function guard<C = unknown>(handler: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    const badHost = checkHost(req);
    if (badHost) return badHost;
    try {
      return await handler(req, ctx);
    } catch (e) {
      if (e instanceof ServiceUnavailable) return error(503, 'evidence dataset unavailable');
      if (e instanceof CapacityExceeded) return error(429, `this demo keeps at most ${MAX_DECISIONS} approvals and corrections; restart the server to start over`);
      return internal(e);
    }
  };
}
