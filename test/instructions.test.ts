import { describe, expect, it, vi } from "vitest";
import {
  REFERENCED_TOOLS,
  SERVER_INSTRUCTIONS,
  warnOnMissingTools,
} from "../src/instructions.ts";

describe("server instructions", () => {
  it("fit the client limits, with the essentials up front", () => {
    // Claude Code cuts at 4096 characters, OpenAI weighs the first 512
    expect(SERVER_INSTRUCTIONS.length).toBeLessThanOrEqual(4096);
    const head = SERVER_INSTRUCTIONS.slice(0, 512);
    for (const essential of ["sola lettura", "list_shops", "shop_ids", "find_kb_candidates"]) {
      expect(head).toContain(essential);
    }
  });

  it("list every tool they name, so the catalog check covers them", () => {
    const named = new Set(SERVER_INSTRUCTIONS.match(/\b(?:get|list|find|search)_[a-z_]+/g));
    expect([...named].sort()).toEqual([...REFERENCED_TOOLS].sort());
  });

  it("warn when the backend catalog lost a referenced tool", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(warnOnMissingTools(REFERENCED_TOOLS)).toEqual([]);
    expect(log).not.toHaveBeenCalled();

    expect(warnOnMissingTools(REFERENCED_TOOLS.filter((name) => name !== "get_shop_details"))).toEqual([
      "get_shop_details",
    ]);
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});
