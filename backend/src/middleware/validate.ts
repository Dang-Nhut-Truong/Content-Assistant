import type { Request } from 'express';
import type { z } from 'zod';
import { badRequest } from '../utils/http-error.js';

/** Parses and validates part of a request with a Zod schema; throws a 400 with field details. */
export function parse<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const details = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    throw badRequest(details.map((d) => (d.field ? `${d.field}: ${d.message}` : d.message)).join('; '), details);
  }
  return result.data;
}

export const body = <S extends z.ZodType>(req: Request, schema: S) => parse(schema, req.body);
export const query = <S extends z.ZodType>(req: Request, schema: S) => parse(schema, req.query);
export const idParam = (req: Request, name = 'id'): string => {
  const value = req.params[name];
  if (typeof value !== 'string' || !/^[a-z0-9]{10,40}$/i.test(value)) throw badRequest(`Invalid ${name}`);
  return value;
};
