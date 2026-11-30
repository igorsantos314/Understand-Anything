import { describe, it, expect } from "vitest";
import {
  stripTokenFromLocation,
  tokenFromSearch,
} from "../session";

describe("dashboard token transport", () => {
  it("reads a bootstrap token from the query string", () => {
    expect(tokenFromSearch("?token=abc")).toBe("abc");
    expect(tokenFromSearch("?onboard=force")).toBeNull();
  });

  it("removes the token while preserving other parameters and the hash", () => {
    expect(
      stripTokenFromLocation("/", "?token=secret&onboard=force", "#layer-x"),
    ).toBe("/?onboard=force#layer-x");
    expect(stripTokenFromLocation("/", "?token=secret", "")).toBe("/");
    expect(stripTokenFromLocation("/", "", "#top")).toBe("/#top");
  });
});
