import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@aevora/ui', '@aevora/contracts'],
  output: 'standalone',
  reactStrictMode: true,
};

export default nextConfig;
