import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  experimental: {
    // CV imports and compliance documents are uploaded through server actions (10 MB max each)
    serverActions: { bodySizeLimit: "12mb" },
  },
  // pdf-parse and mammoth read files with Node APIs: keep them out of the server bundle
  serverExternalPackages: ["pdf-parse", "mammoth"],
};

export default nextConfig;
