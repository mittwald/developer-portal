/** One host key from `static/ssh/known_hosts`, as passed to the client */
export interface SshHostKey {
  hostname: string;
  keyType: string;
  /** OpenSSH-style SHA256 fingerprint, e.g. `SHA256:6qTx…` */
  fingerprint: string;
  /** The complete `known_hosts` line */
  line: string;
}

export interface SshHostKeysData {
  keys: SshHostKey[];
}

function isSshHostKey(value: unknown): value is SshHostKey {
  return (
    typeof value === "object" &&
    value !== null &&
    "hostname" in value &&
    typeof value.hostname === "string" &&
    "keyType" in value &&
    typeof value.keyType === "string" &&
    "fingerprint" in value &&
    typeof value.fingerprint === "string" &&
    "line" in value &&
    typeof value.line === "string"
  );
}

export function isSshHostKeysData(value: unknown): value is SshHostKeysData {
  return (
    typeof value === "object" &&
    value !== null &&
    "keys" in value &&
    Array.isArray(value.keys) &&
    value.keys.every(isSshHostKey)
  );
}
