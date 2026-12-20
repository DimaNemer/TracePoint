import {
  EventEmitter,
} from "node:events";

import type {
  ClientRequest,
} from "node:http";

import {
  describe,
  expect,
  it,
} from "vitest";

import {
  trackRequestDrainage,
} from "../../../lib/monitoring/request-drainage";

class MockSocket extends EventEmitter {
  closed = false;

  close() {
    this.closed = true;

    this.emit("close", false);
  }
}

class MockRequest extends EventEmitter {
  socket: MockSocket | null = null;

  assignSocket(socket: MockSocket) {
    this.socket = socket;

    this.emit("socket", socket);
  }

  close() {
    this.emit("close");
  }
}

function track(request: MockRequest) {
  return trackRequestDrainage(
    request as unknown as ClientRequest
  );
}

describe("HTTP request drainage", () => {

  // Test 1

  it("waits for the request to close", async () => {
    const request = new MockRequest();

    const drainage = track(request);

    let finished = false;

    const pending = drainage.drained
      .then(() => {
        finished = true;
      });

    await Promise.resolve();

    expect(finished).toBe(false);

    request.close();

    await pending;

    expect(finished).toBe(true);
  });

  // Test 2

  it("waits for socket closure after request closure", async () => {
    const request = new MockRequest();

    const socket = new MockSocket();

    const drainage = track(request);

    request.assignSocket(socket);

    let finished = false;

    const pending = drainage.drained
      .then(() => {
        finished = true;
      });

    request.close();

    await Promise.resolve();

    expect(finished).toBe(false);

    socket.close();

    await pending;

    expect(finished).toBe(true);
  });

  // Test 3

  it("waits for request closure after socket closure", async () => {
    const request = new MockRequest();

    const socket = new MockSocket();

    const drainage = track(request);

    request.assignSocket(socket);

    let finished = false;

    const pending = drainage.drained
      .then(() => {
        finished = true;
      });

    socket.close();

    await Promise.resolve();

    expect(finished).toBe(false);

    request.close();

    await pending;

    expect(finished).toBe(true);
  });

  // Test 4

  it("tracks an already assigned socket", async () => {
    const request = new MockRequest();

    const socket = new MockSocket();

    request.assignSocket(socket);

    const drainage = track(request);

    let finished = false;

    const pending = drainage.drained
      .then(() => {
        finished = true;
      });

    request.close();

    await Promise.resolve();

    expect(finished).toBe(false);

    socket.close();

    await pending;

    expect(finished).toBe(true);
  });

  // Test 5

  it("ignores an already closed socket", async () => {
    const request = new MockRequest();

    const socket = new MockSocket();

    socket.close();

    request.assignSocket(socket);

    const drainage = track(request);

    request.close();

    await expect(drainage.drained)
      .resolves.toBeUndefined();
  });

  // Test 6

  it("does not track the same socket twice", async () => {
    const request = new MockRequest();

    const socket = new MockSocket();

    const drainage = track(request);

    request.assignSocket(socket);

    request.assignSocket(socket);

    expect(socket.listenerCount("close"))
      .toBe(1);

    request.close();

    socket.close();

    await expect(drainage.drained)
      .resolves.toBeUndefined();
  });

  // Test 7

  it("waits for all tracked sockets", async () => {
    const request = new MockRequest();

    const firstSocket = new MockSocket();

    const secondSocket = new MockSocket();

    const drainage = track(request);

    request.assignSocket(firstSocket);

    request.assignSocket(secondSocket);

    let finished = false;

    const pending = drainage.drained
      .then(() => {
        finished = true;
      });

    request.close();

    firstSocket.close();

    await Promise.resolve();

    expect(finished).toBe(false);

    secondSocket.close();

    await pending;

    expect(finished).toBe(true);
  });

  // Test 8

  it("removes the request socket listener after drainage", async () => {
    const request = new MockRequest();

    const socket = new MockSocket();

    const drainage = track(request);

    request.assignSocket(socket);

    expect(request.listenerCount("socket"))
      .toBe(1);

    request.close();

    socket.close();

    await drainage.drained;

    expect(request.listenerCount("socket"))
      .toBe(0);

    expect(request.listenerCount("close"))
      .toBe(0);

    expect(socket.listenerCount("close"))
      .toBe(0);
  });

  // Test 9

  it("supports multiple consumers waiting for drainage", async () => {
    const request = new MockRequest();

    const socket = new MockSocket();

    const drainage = track(request);

    request.assignSocket(socket);

    const first = drainage.drained;

    const second = drainage.drained;

    request.close();

    socket.close();

    await expect(
      Promise.all([first, second])
    ).resolves.toEqual([
      undefined,
      undefined,
    ]);
  });
});