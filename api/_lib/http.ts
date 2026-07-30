import type { IncomingMessage } from 'node:http';

export interface ApiRequest extends IncomingMessage {
  method?: string;
  body?: unknown;
  headers: IncomingMessage['headers'];
}

export interface ApiResponse {
  status(code: number): ApiResponse;
  json(payload: unknown): void;
  send(payload: Buffer | string): void;
  setHeader(name: string, value: number | string | readonly string[]): unknown;
}
