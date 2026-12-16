import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { MCP, RELAY } from "../../../src/contract/types";
import type { McpToolInputs, McpToolName, McpToolOutputs } from "../../../src/contract/types";

export type Bot = {
  call<K extends McpToolName>(name: K, input: McpToolInputs[K]): Promise<McpToolOutputs[K]>;
  close(): Promise<void>;
};

const CLIENT_INFO = { name: "character-room-e2e-bot", version: "1.0.0" } as const;

export const connectBot = async (port: number, token: string): Promise<Bot> => {
  const client = new Client(CLIENT_INFO);
  const transport = new StreamableHTTPClientTransport(new URL(`http://${RELAY.defaultHost}:${port}${MCP.path}`), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  return {
    call: async (name, input) => {
      const result = await client.callTool({ name, arguments: input });
      const content = Array.isArray(result.content) ? result.content : [];
      const text = typeof content[0]?.text === "string" ? content[0].text : "";
      if (result.isError === true) throw new Error(`${name} が失敗: ${text}`);
      return JSON.parse(text);
    },
    close: () => client.close(),
  };
};
