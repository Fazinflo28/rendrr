/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  poweredByHeader: false,
  // The UI is a client-only app ported from ui/rendrr-ui.html; type errors in the ported JS are not checked.
  eslint: { ignoreDuringBuilds: true },
  // The editor uses the shared timeline module and render plan (TypeScript source), so it plays what renders.
  transpilePackages: ["@rendrr/shared"],
  // app.rendrr.live/download: the public page to get Rendrr for Mac or Windows (served by the API, which holds the
  // installers and picks the page by the browser).
  // Security headers on every page: no other site may frame Rendrr (so nobody can trick a click on Allow or Delete),
  // browsers stay on https, file types are not guessed, and other sites are told only the origin when a link is followed.
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
        { key: "Strict-Transport-Security", value: "max-age=31536000" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ],
    }];
  },
  async redirects() {
    return [{ source: "/download", destination: "https://api.rendrr.live/download", permanent: false }];
  },
};
export default nextConfig;
