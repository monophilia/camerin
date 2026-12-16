import { RELAY } from "../../contract/types";
import type { PresenceMode, RelayServerEvent } from "../../contract/types";

export type HubClient = { readonly id: string; send(text: string): void };

export type ClientHub = {
  canAccept(): boolean;
  add(client: HubClient): () => void;
  broadcast(event: RelayServerEvent): void;
  setPresence(clientId: string, mode: PresenceMode): void;
  presenceMode(): PresenceMode;
  onPresenceChange(listener: (mode: PresenceMode) => void): void;
};

type Entry = { readonly client: HubClient; readonly mode: PresenceMode };

const aggregate = (entries: Iterable<Entry>): PresenceMode => {
  const modes = new Set(Array.from(entries, (entry) => entry.mode));
  return modes.has("manual") ? "manual" : modes.has("auto") ? "auto" : "hidden";
};

export const createClientHub = (): ClientHub => {
  const entries = new Map<string, Entry>();
  const listeners: Array<(mode: PresenceMode) => void> = [];
  const last: { current: PresenceMode } = { current: "hidden" };

  const presenceMode = (): PresenceMode => aggregate(entries.values());
  const notifyIfChanged = (): void => {
    const mode = presenceMode();
    if (mode === last.current) return;
    last.current = mode;
    for (const listener of listeners) listener(mode);
  };

  return {
    canAccept: () => entries.size < RELAY.maxClients,
    add: (client) => {
      entries.set(client.id, { client, mode: "hidden" });
      notifyIfChanged();
      return () => {
        entries.delete(client.id);
        notifyIfChanged();
      };
    },
    broadcast: (event) => {
      const text = JSON.stringify(event);
      for (const { client } of entries.values()) {
        try {
          client.send(text);
        } catch {
          continue;
        }
      }
    },
    setPresence: (clientId, mode) => {
      const entry = entries.get(clientId);
      if (entry === undefined) return;
      entries.set(clientId, { client: entry.client, mode });
      notifyIfChanged();
    },
    presenceMode,
    onPresenceChange: (listener) => {
      listeners.push(listener);
    },
  };
};
