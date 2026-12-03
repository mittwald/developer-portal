import React from "react";
import Translate from "@docusaurus/Translate";
import { usePluginData } from "@docusaurus/useGlobalData";
import CodeBlock from "@theme/CodeBlock";
import MDXComponents from "@theme/MDXComponents";
import {
  isSshHostKeysData,
  type SshHostKey,
} from "@site/src/plugins/sshHostKeysData";

const MDXTable = MDXComponents.table;
const MDXCode = MDXComponents.code;

function useSshHostKeys(): SshHostKey[] {
  const data = usePluginData("ssh-host-keys");
  if (!isSshHostKeysData(data)) {
    throw new Error("SSH host key data is missing or invalid");
  }
  return data.keys;
}

/** Table of the SHA256 fingerprints of all SSH host keys */
export function SshHostKeyFingerprints() {
  const keys = useSshHostKeys();
  return (
    <MDXTable>
      <thead>
        <tr>
          <th>
            <Translate id="sshHostKeys.hostname">SSH hostname</Translate>
          </th>
          <th>
            <Translate id="sshHostKeys.fingerprint">
              SHA256 fingerprint
            </Translate>
          </th>
        </tr>
      </thead>
      <tbody>
        {keys.map((key) => (
          <tr key={key.line}>
            <td>
              <MDXCode>{key.hostname}</MDXCode>
            </td>
            <td>
              <MDXCode>{key.fingerprint}</MDXCode>
            </td>
          </tr>
        ))}
      </tbody>
    </MDXTable>
  );
}

/** All SSH host keys as `known_hosts` lines */
export function SshKnownHosts() {
  const keys = useSshHostKeys();
  return (
    <CodeBlock language="text" title="known_hosts">
      {keys.map((key) => key.line).join("\n")}
    </CodeBlock>
  );
}
