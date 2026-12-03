import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { LoadContext, Plugin } from "@docusaurus/types";
import type { SshHostKey, SshHostKeysData } from "./sshHostKeysData";

/** Path of the published file, relative to the site directory */
export const KNOWN_HOSTS_FILE = "static/ssh/known_hosts";

/** Computes the fingerprint the way `ssh-keygen -lf` prints it */
function fingerprintOf(base64Key: string): string {
  const digest = createHash("sha256")
    .update(Buffer.from(base64Key, "base64"))
    .digest("base64")
    .replace(/=+$/, "");
  return `SHA256:${digest}`;
}

function parseKnownHosts(content: string): SshHostKey[] {
  return content
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => {
      const [hostname, keyType, base64Key] = line.split(/\s+/);
      if (!hostname || !keyType || !base64Key) {
        throw new Error(`Invalid line in ${KNOWN_HOSTS_FILE}: ${line}`);
      }
      return {
        hostname,
        keyType,
        fingerprint: fingerprintOf(base64Key),
        line: `${hostname} ${keyType} ${base64Key}`,
      };
    });
}

/**
 * Makes the SSH host keys from `static/ssh/known_hosts` available to the
 * `SshHostKeys` components. The file is published as is (under
 * `/ssh/known_hosts`), the fingerprint table and the code block on the
 * platform overview are rendered from it, so there is a single source to
 * update when a cluster is added or a key changes.
 */
export default function sshHostKeysPlugin(
  context: LoadContext,
): Plugin<SshHostKeysData> {
  const file = path.join(context.siteDir, KNOWN_HOSTS_FILE);

  return {
    name: "ssh-host-keys",
    async loadContent() {
      return {
        keys: parseKnownHosts(await fs.promises.readFile(file, "utf-8")),
      };
    },
    async contentLoaded({ content, actions }) {
      actions.setGlobalData(content);
    },
    getPathsToWatch() {
      return [file];
    },
  };
}
