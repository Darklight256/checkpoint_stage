/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: "standalone",
  experimental: {
    cpus: 2,
    serverActions: { bodySizeLimit: "2mb" },
  },
};
module.exports = nextConfig;
