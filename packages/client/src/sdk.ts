// Package root. `createPaseoClient` validates every daemon message with the strict
// zod-aot codec, and loading that validator costs ~330 ms and ~30 MB of heap.
// Code inside the daemon talks to its own daemon and imports
// "@getpaseo/client/internal/api" (./index.ts) instead, which stays on the lean codec.
export * from "./index.js";
import { DaemonClient } from "./daemon-client.js";
import { createPaseoApi, type PaseoClient, type PaseoClientConfig } from "./index.js";

export function createPaseoClient(config: PaseoClientConfig): PaseoClient {
  const daemonClient = new DaemonClient({
    ...config,
    clientId: config.clientId ?? createGeneratedClientId(),
    clientType: "cli",
  });
  const api = createPaseoApi(daemonClient);
  return {
    ...api,
    connect: () => daemonClient.connect(),
    close: async () => {
      try {
        await api.dispose();
      } finally {
        await daemonClient.close();
      }
    },
    ensureConnected: () => daemonClient.ensureConnected(),
    getConnectionState: () => daemonClient.getConnectionState(),
  };
}

function createGeneratedClientId(): string {
  const randomId =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `paseo-sdk-${randomId}`;
}
