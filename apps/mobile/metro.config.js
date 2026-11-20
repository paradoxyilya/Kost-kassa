const { getDefaultConfig } = require("expo/metro-config");
// SDK 58 сам понимает pnpm воркспейсы, ничего настраивать не надо
module.exports = getDefaultConfig(__dirname);
