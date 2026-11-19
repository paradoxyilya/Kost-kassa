const { getDefaultConfig } = require("expo/metro-config");
// SDK 58 detects pnpm workspaces and isolated dependencies automatically.
module.exports = getDefaultConfig(__dirname);
