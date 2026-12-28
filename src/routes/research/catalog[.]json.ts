import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/research/catalog.json')({
  server: {
    handlers: {
      GET: async () => {
        const [{ canonicalJson, catalog }, { getSecurityHeaders }] = await Promise.all([
          import('#/lib/server/research-catalog'),
          import('#/lib/server/security-headers'),
        ]);
        return new Response(canonicalJson(catalog), {
          headers: {
            ...getSecurityHeaders(process.env.NODE_ENV === 'production'),
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        });
      },
      HEAD: async () => {
        const { getSecurityHeaders } = await import('#/lib/server/security-headers');
        return new Response(null, {
          headers: {
            ...getSecurityHeaders(process.env.NODE_ENV === 'production'),
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        });
      },
    },
  },
});
