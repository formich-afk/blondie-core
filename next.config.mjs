/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    outputFileTracingIncludes: {
      '/api/xiox': ['./app/**/*', './components/**/*', './lib/**/*']
    }
  }
};

export default nextConfig;
