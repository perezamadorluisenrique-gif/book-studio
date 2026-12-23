/// <reference types="node" />
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A stand-in for the shop: the answers of its docs/api.md, over https and with its CORS rules
// (config/cors.php), so a call the real shop would refuse fails here too.

export const SHOP = "https://shop.book-studio.test";

interface Key {
  status: "active" | "revoked";
  plugin: string;
  max: number;
  devices: Set<string>;
  /** The newest version this key may download. */
  version: string;
}

export interface FakeShop {
  port: number;
  keys: Map<string, Key>;
  zips: Map<string, Buffer>;
  /** Paths asked, in order. */
  calls: string[];
  /** Everything sent in a body. */
  sent: string[];
  origins: string[];
  /** Stop the next downloads half way. */
  cut: boolean;
  close(): void;
}

export async function fakeShop(): Promise<FakeShop> {
  const dir = mkdtempSync(join(tmpdir(), "bs-shop-"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=shop.book-studio.test", "-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem")], { stdio: "ignore" });
  const shop: FakeShop = { port: 0, keys: new Map(), zips: new Map(), calls: [], sent: [], origins: [], cut: false, close: () => server.close() };
  const server = createServer({ key: readFileSync(join(dir, "key.pem")), cert: readFileSync(join(dir, "cert.pem")) }, (req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const path = (req.url ?? "").split("?")[0].replace("/api/v1/license/", "");
      const origin = req.headers.origin ?? "";
      const cors: Record<string, string> = shop.origins.includes(origin) ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
      if (req.method === "OPTIONS") {
        res.writeHead(204, { ...cors, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "content-type, accept, authorization, x-requested-with" }).end();
        return;
      }
      shop.calls.push(path);
      const text = Buffer.concat(chunks).toString();
      shop.sent.push(text);
      const json = (status: number, body: unknown) => void res.writeHead(status, { ...cors, "Content-Type": "application/json" }).end(JSON.stringify(body));
      if (req.method === "GET" && path.startsWith("download/")) {
        const zip = shop.zips.get(path.split("/")[2]);
        if (!zip) return json(404, {});
        res.writeHead(200, { ...cors, "Content-Type": "application/zip", "Content-Length": zip.length });
        if (shop.cut) res.write(zip.subarray(0, zip.length / 2), () => res.destroy());
        else res.end(zip);
        return;
      }
      const body = (text ? JSON.parse(text) : {}) as { license_key?: string; kind?: string; install_id?: string };
      const key = shop.keys.get(path === "download" ? (req.headers.authorization ?? "").replace("Bearer ", "") : (body.license_key ?? ""));
      const id = body.install_id ?? "";
      if (path !== "download" && (body.kind !== "obsidian" || !/^[0-9a-f-]{36}$/.test(id))) return json(422, {});
      if (!key) return path === "validate" ? json(200, { valid: false }) : json(404, { error: "License not found." });
      const good = key.status === "active";
      switch (path) {
        case "validate":
          return json(200, { valid: good, plugin: key.plugin, activated: key.devices.has(id), latest_version: [...shop.zips.keys()].sort().pop() });
        case "activate":
          if (!good) return json(403, { error: "License is expired or revoked." });
          if (!key.devices.has(id) && key.devices.size >= key.max) return json(409, { error: "No activation slots available." });
          key.devices.add(id);
          return json(200, { activated: true, kind: "obsidian", expires_at: null });
        case "deactivate":
          return key.devices.delete(id) ? json(200, { deactivated: true }) : json(404, {});
        case "download":
          return good ? json(200, { url: `${SHOP}/api/v1/license/download/7/${key.version}?signature=x`, version: key.version, expires_at: "" }) : json(403, {});
      }
      json(404, {});
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  shop.port = (server.address() as AddressInfo).port;
  return shop;
}
