import { fileURLToPath } from 'node:url';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ['seatlock-shared'],
  output: 'standalone',
  // Trace from the monorepo root so the standalone server includes the shared workspace package
  outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
  // The browser always calls same-origin /api. In dev this forwards to the API; in production
  // Caddy routes /api to the API container before the request ever reaches Next.
  async rewrites() {
    const api = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';
    return [{ source: '/api/:path*', destination: `${api}/api/:path*` }];
  },
};

export default nextConfig;
