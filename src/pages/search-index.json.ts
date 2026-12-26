import type { APIRoute } from 'astro';
import { getSearchEntries } from '../lib/archive.ts';

export const GET: APIRoute = () => {
  const base = import.meta.env.BASE_URL;
  const entries = getSearchEntries(base);
  return new Response(JSON.stringify(entries), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
};
