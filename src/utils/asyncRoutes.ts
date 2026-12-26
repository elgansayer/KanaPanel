import type { Express, NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * Express 4 ignores the promise of an async handler, so one that fails ends the whole process. This
 * makes every handler added to `app` from now on pass its failure to the error handler instead.
 */
export function forwardAsyncErrors(app: Express): void {
  const wrap = (arg: unknown): unknown => {
    // Four parameters mark an error handler, which Express tells apart by that number.
    if (typeof arg !== 'function' || arg.length === 4) return arg;
    const handler = arg as RequestHandler;
    return (req: Request, res: Response, next: NextFunction) => {
      const result: unknown = handler(req, res, next);
      if (result instanceof Promise) result.catch(next);
    };
  };
  for (const method of ['get', 'post', 'delete', 'all', 'use'] as const) {
    const add = app[method].bind(app) as (...args: unknown[]) => unknown;
    Object.assign(app, { [method]: (...args: unknown[]) => add(...args.map(wrap)) });
  }
}

/** The last handler. It answers in JSON and keeps the reason in the server's log. */
export function sendError(err: unknown, req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) {
    next(err); // Too late for an answer: Express closes the connection
    return;
  }
  const { code, status } = (err && typeof err === 'object' ? err : {}) as { code?: unknown; status?: unknown };
  if (typeof code === 'string' && code.startsWith('LIMIT_')) {
    res.status(413).json({
      error: 'Upload exceeds file size or file count limit (max 60 MB in total, 35 MB PDF / 40 pages for cloud AI, or 250 files / 12 MB each for processed folders).',
    });
    return;
  }
  if (err instanceof SyntaxError && status !== undefined) {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }
  if (typeof status === 'number' && status >= 400 && status < 500) {
    res.status(status).json({ error: status === 413 ? 'The request is too large.' : 'Invalid request.' });
    return;
  }
  console.error(`${req.method} ${req.path} failed:`, err);
  res.status(500).json({ error: 'Internal server error.' });
}
