#!/usr/bin/env node
// Unipiazza MCP — one-time setup for local stdio mode
// Usage: npm run setup
//
// Flow:
//   1. Calls /api/partner/mcp/auth/init to get a session_id and auth_url
//   2. Opens the auth_url in the browser (the partner logs in and authorizes)
//   3. Polls /api/partner/mcp/auth/poll/:session_id every 2s
//   4. When the key is ready, writes PARTNER_API_KEY to .env

import { execFile } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { initBackendAuthSession, pollBackendAuthSession } from "./backend.js";

const ENV_PATH = resolve(process.cwd(), ".env");
const POLL_INTERVAL_MS = 2000;
const MAX_POLLS = 150; // 5 minutes

function openBrowser(url: string): void {
  // execFile passes the URL as an argument, never through a shell
  if (process.platform === "darwin") execFile("open", [url]);
  else if (process.platform === "win32") execFile("cmd", ["/c", "start", "", url]);
  else execFile("xdg-open", [url]);
}

function writeKeyToEnv(apiKey: string): void {
  const line = `PARTNER_API_KEY=${apiKey}`;

  if (!existsSync(ENV_PATH)) {
    writeFileSync(ENV_PATH, line + "\n", "utf8");
    return;
  }

  const existing = readFileSync(ENV_PATH, "utf8");
  const updated = existing.includes("PARTNER_API_KEY=")
    ? existing.replace(/^PARTNER_API_KEY=.*/m, line)
    : existing.trimEnd() + "\n" + line + "\n";
  writeFileSync(ENV_PATH, updated, "utf8");
}

async function poll(sessionId: string): Promise<string> {
  for (let i = 0; i < MAX_POLLS; i++) {
    await sleep(POLL_INTERVAL_MS);
    process.stdout.write(".");

    try {
      const result = await pollBackendAuthSession(sessionId);
      if (result.status === "complete") {
        process.stdout.write("\n");
        return result.api_key;
      }
    } catch {
      // Network hiccup, keep trying
    }
  }

  throw new Error("Timeout: authorization not completed within 5 minutes.");
}

async function main(): Promise<void> {
  console.log("Unipiazza MCP setup\n");

  if (process.env.PARTNER_API_KEY) {
    console.log("PARTNER_API_KEY is already set in the environment.");
    console.log("Delete it from .env and re-run this script to generate a new key.");
    return;
  }

  const { session_id, auth_url } = await initBackendAuthSession();

  console.log("Opening the authorization page in your browser:");
  console.log(`\n  ${auth_url}\n`);
  console.log("If the browser does not open, copy the URL above.");
  console.log("Log in with your Unipiazza account and click 'Autorizza'.\n");
  openBrowser(auth_url);

  process.stdout.write("Waiting for authorization ");
  const apiKey = await poll(session_id);

  writeKeyToEnv(apiKey);
  console.log(`\nDone! PARTNER_API_KEY has been saved to ${ENV_PATH}`);
  console.log("You can now start the MCP server with: npm start");
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
