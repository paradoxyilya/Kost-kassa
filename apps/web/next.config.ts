import type { NextConfig } from "next";

const config: NextConfig = {
  devIndicators: false,
  transpilePackages: ["@kassa/ui", "@kassa/shared"],
};

export default config;
