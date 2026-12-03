/** @type {import('next').NextConfig} */
const nextConfig = {
  // Type and lint errors fail the build (they used to be ignored).
  images: {
    unoptimized: true,
  },
  // pdf.js (inside unpdf) is loaded at runtime rather than bundled.
  serverExternalPackages: ["unpdf"],
}

export default nextConfig
