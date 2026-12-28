import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/research/$id/v/$version/manifest.json')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const [{ canonicalJson, lookup }, { getSecurityHeaders }] = await Promise.all([
          import('#/lib/server/research-catalog'),
          import('#/lib/server/security-headers'),
        ]);
        const baseHeaders = {
          ...getSecurityHeaders(process.env.NODE_ENV === 'production'),
          'Cache-Control': 'no-store',
        };
        const entry = lookup(params.id, params.version);
        if (entry?.report.status !== 'completed') {
          return new Response(null, { status: 404, headers: baseHeaders });
        }
        return new Response(canonicalJson(entry.report), {
          status: 200,
          headers: {
            ...baseHeaders,
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': `attachment; filename="${params.id}-v${params.version}.json"`,
          },
        });
      },
      HEAD: async ({ params }) => {
        const [{ lookup }, { getSecurityHeaders }] = await Promise.all([
          import('#/lib/server/research-catalog'),
          import('#/lib/server/security-headers'),
        ]);
        const baseHeaders = {
          ...getSecurityHeaders(process.env.NODE_ENV === 'production'),
          'Cache-Control': 'no-store',
        };
        const entry = lookup(params.id, params.version);
        if (entry?.report.status !== 'completed') {
          return new Response(null, { status: 404, headers: baseHeaders });
        }
        return new Response(null, {
          status: 200,
          headers: {
            ...baseHeaders,
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': `attachment; filename="${params.id}-v${params.version}.json"`,
          },
        });
      },
    },
  },
});
