/** Application errors that map to HTTP responses. Anything else is an internal error (500). */
export class AppError extends Error {
  override readonly name = 'AppError';
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const notFound = (what: string): AppError => new AppError(404, 'not_found', `${what} was not found`);
export const conflict = (code: string, message: string): AppError => new AppError(409, code, message);
export const badRequest = (code: string, message: string): AppError => new AppError(400, code, message);
