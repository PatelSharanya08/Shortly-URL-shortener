import { Request, Response, NextFunction } from 'express';

// Must have 4 params for Express to recognize this as an error handler,
// even though `next` is unused.
export function errorHandler(err: Error, req: Request, res: Response, next: NextFunction) {
  const type = (err as Error & { type?: string }).type;
  if (type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid JSON body' });
  if (type === 'entity.too.large') return res.status(413).json({ message: 'Request body too large' });
  console.error(err);
  res.status(500).json({
    error: 'InternalServerError',
    message: 'Something went wrong',
  });
}
