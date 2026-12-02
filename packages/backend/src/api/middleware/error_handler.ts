import { ErrorRequestHandler } from 'express';
import { logger } from '@/config';

interface HttpError extends Error {
  statusCode?: number;
}

function isHttpError(error: unknown): error is HttpError {
  return error instanceof Error;
}

function resolveStatusCode(error: unknown): number {
  if (isHttpError(error) && typeof error.statusCode === 'number') {
    return error.statusCode;
  }
  return 500;
}

function resolveMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

/**
 * Centralized Express error handler. Never leaks stack traces to clients;
 * maps domain errors carrying a `statusCode` to that HTTP status.
 */
export const errorHandlerMiddleware: ErrorRequestHandler = (error, req, res, _next) => {
  const statusCode = resolveStatusCode(error);
  const message = resolveMessage(error);

  logger.error({ message, path: req.path, statusCode });

  res.status(statusCode).json({ error: message });
};
