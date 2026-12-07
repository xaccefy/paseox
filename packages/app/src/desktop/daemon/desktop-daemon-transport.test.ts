import { describe, expect, it, vi } from "vitest";
import {
  buildDesktopDaemonTransportUrl,
  createDesktopDaemonTransportFactory,
} from "./desktop-daemon-transport";
import { createFakeLocalDaemonTransportRpc } from "./test-local-daemon-transport-rpc";

const LOCAL_URL = "paseo+desktop://socket?path=%2Ftmp%2Fpaseo.sock";

describe("desktop-daemon-transport", () => {
  it("uses the main-process event as readiness when it races registration", async () => {
    const rpc = createFakeLocalDaemonTransportRpc();
    const cleanup = vi.fn();
    const transportFactory = createDesktopDaemonTransportFactory(rpc);
    expect(transportFactory).not.toBeNull();

    const transport = transportFactory!({ url: LOCAL_URL });

    const onOpen = vi.fn();
    transport.onOpen(onOpen);

    rpc.resolveListen(cleanup);
    await Promise.resolve();

    const sessionId = rpc.openCalls[0]?.sessionId ?? "";
    expect(sessionId).not.toBe("");
    rpc.emitEvent({ sessionId, kind: "open" });
    expect(onOpen).toHaveBeenCalledTimes(1);

    rpc.resolveRegistration();
    await Promise.resolve();

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("does not start a session when listener setup finishes after close", async () => {
    const rpc = createFakeLocalDaemonTransportRpc();
    const cleanup = vi.fn();

    const transportFactory = createDesktopDaemonTransportFactory(rpc);
    expect(transportFactory).not.toBeNull();

    const transport = transportFactory!({ url: LOCAL_URL });

    transport.close();

    rpc.resolveListen(cleanup);
    await Promise.resolve();
    await Promise.resolve();

    expect(rpc.openCalls).toHaveLength(0);
    expect(rpc.closedSessions).toHaveLength(1);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("cancels a registered session while readiness is pending", async () => {
    const rpc = createFakeLocalDaemonTransportRpc();
    const transportFactory = createDesktopDaemonTransportFactory(rpc);
    expect(transportFactory).not.toBeNull();

    const transport = transportFactory!({ url: LOCAL_URL });
    rpc.resolveListen(vi.fn());
    await Promise.resolve();

    const sessionId = rpc.openCalls[0]?.sessionId ?? "";
    expect(sessionId).not.toBe("");

    transport.close();

    expect(rpc.closedSessions).toEqual([sessionId]);
  });

  it("passes Remote SSH parameters to the desktop transport bridge", async () => {
    const rpc = createFakeLocalDaemonTransportRpc();
    const transportFactory = createDesktopDaemonTransportFactory(rpc);
    expect(transportFactory).not.toBeNull();

    const url = buildDesktopDaemonTransportUrl({
      transportType: "ssh",
      host: "deploy@example.com",
      sshPort: 2222,
      daemonPort: 7777,
    });
    transportFactory!({ url });
    rpc.resolveListen(vi.fn());
    await Promise.resolve();

    expect(rpc.openCalls).toHaveLength(1);
    expect(rpc.openCalls[0]?.target).toEqual({
      transportType: "ssh",
      host: "deploy@example.com",
      sshPort: 2222,
      daemonPort: 7777,
    });
  });

  it("reports socket and pipe sessions as local and Remote SSH sessions as remote", () => {
    const transportFactory = createDesktopDaemonTransportFactory(
      createFakeLocalDaemonTransportRpc(),
    );
    const open = (target: Parameters<typeof buildDesktopDaemonTransportUrl>[0]) =>
      transportFactory!({ url: buildDesktopDaemonTransportUrl(target) });

    expect(open({ transportType: "socket", transportPath: "/tmp/paseo.sock" }).local).toBe(true);
    expect(open({ transportType: "pipe", transportPath: "\\\\.\\pipe\\paseo" }).local).toBe(true);
    expect(open({ transportType: "ssh", host: "deploy@example.com" }).local).toBe(false);
  });

  it.each([0, 65536])("rejects an out-of-range Remote SSH port (%s)", (sshPort) => {
    const transportFactory = createDesktopDaemonTransportFactory(
      createFakeLocalDaemonTransportRpc(),
    );
    expect(transportFactory).not.toBeNull();

    const url = buildDesktopDaemonTransportUrl({
      transportType: "ssh",
      host: "deploy@example.com",
      sshPort,
    });

    expect(() => transportFactory!({ url })).toThrow("Invalid SSH transport target");
  });

  it("transfers binary messages as Uint8Array without Base64 conversion", async () => {
    const rpc = createFakeLocalDaemonTransportRpc();
    const transportFactory = createDesktopDaemonTransportFactory(rpc);
    const transport = transportFactory!({ url: LOCAL_URL });
    const received: Array<{ data: unknown; isBinary: boolean }> = [];
    transport.onMessage((data, isBinary) => {
      received.push({ data, isBinary });
    });

    rpc.resolveListen(vi.fn());
    await Promise.resolve();
    const sessionId = rpc.openCalls[0]?.sessionId ?? "";
    rpc.emitEvent({ sessionId, kind: "open" });

    transport.send(new Uint8Array([10, 20, 30]));
    rpc.emitEvent({ sessionId, kind: "message", binary: new Uint8Array([40, 50]) });
    rpc.emitEvent({ sessionId, kind: "message", text: '{"ok":true}' });

    expect(rpc.recordedSends).toHaveLength(1);
    expect(rpc.recordedSends[0]?.binaryBase64).toBeUndefined();
    expect(Array.from(rpc.recordedSends[0]?.binary ?? [])).toEqual([10, 20, 30]);
    expect(received).toHaveLength(2);
    expect(received[0]?.isBinary).toBe(true);
    expect(Array.from(received[0]?.data as Uint8Array)).toEqual([40, 50]);
    expect(received[1]).toEqual({ data: '{"ok":true}', isBinary: false });
  });
});
