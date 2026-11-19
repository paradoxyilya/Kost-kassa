jest.mock("@react-native-async-storage/async-storage", () => ({ getItem: jest.fn(), setItem: jest.fn() }));
import { DEFAULT_PREFS, parsePrefs } from "./prefs";

test("saved preferences survive, broken or unknown values fall back to defaults", () => {
  expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
  expect(parsePrefs("{не json")).toEqual(DEFAULT_PREFS);
  expect(parsePrefs(JSON.stringify({ theme: "dark", scanVibrate: false }))).toEqual({ theme: "dark", scanVibrate: false });
  expect(parsePrefs(JSON.stringify({ theme: "purple", scanVibrate: "yes" }))).toEqual(DEFAULT_PREFS);
});
