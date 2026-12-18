/** Error carrying an HTTP status code; thrown from services and handled centrally. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const badRequest = (message: string, details?: unknown) => new HttpError(400, message, details, 'BAD_REQUEST');
export const unauthorized = (message = 'Authentication required') => new HttpError(401, message, undefined, 'UNAUTHORIZED');
export const forbidden = (message = 'Forbidden') => new HttpError(403, message, undefined, 'FORBIDDEN');
export const notFound = (what = 'Resource') => new HttpError(404, `${what} not found`, undefined, 'NOT_FOUND');
export const conflict = (message: string, details?: unknown) => new HttpError(409, message, details, 'CONFLICT');
