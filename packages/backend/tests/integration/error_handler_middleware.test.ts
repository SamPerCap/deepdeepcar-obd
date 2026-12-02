import express, { Express } from 'express';
import request from 'supertest';
import { errorHandlerMiddleware } from '@/api/middleware/error_handler';

describe('errorHandlerMiddleware (Express integration)', () => {
  const buildAppThatThrows = (error: unknown): Express => {
    const app = express();
    app.get('/boom', (_req, _res, next) => {
      next(error);
    });
    app.use(errorHandlerMiddleware);
    return app;
  };

  it('catches a generic Error and responds with 500 and a JSON error body', async () => {
    const app = buildAppThatThrows(new Error('unexpected failure'));

    const response = await request(app).get('/boom');

    expect(response.status).toBe(500);
    expect(response.body).toHaveProperty('error');
    expect(response.body.error).toContain('unexpected failure');
  });

  it('does not leak stack traces in the response body', async () => {
    const app = buildAppThatThrows(new Error('sensitive internal detail'));

    const response = await request(app).get('/boom');

    expect(response.body).not.toHaveProperty('stack');
  });

  it('maps a custom error with a statusCode to that status code', async () => {
    class DomainError extends Error {
      statusCode = 422;
    }
    const app = buildAppThatThrows(new DomainError('invalid domain state'));

    const response = await request(app).get('/boom');

    expect(response.status).toBe(422);
    expect(response.body.error).toContain('invalid domain state');
  });

  it('defaults to 500 when the thrown value is not an Error instance', async () => {
    const app = buildAppThatThrows('a plain string was thrown');

    const response = await request(app).get('/boom');

    expect(response.status).toBe(500);
    expect(response.body).toHaveProperty('error');
  });
});
