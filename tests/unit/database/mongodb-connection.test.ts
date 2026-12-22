import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { connectMock } = vi.hoisted(() => ({
  connectMock: vi.fn(),
}));

const globalForMongo = globalThis as typeof globalThis & {
  _mongoClient?: unknown;
  _mongoConnectionPromise?: unknown;
};

vi.mock("server-only", () => ({}));

vi.mock("mongodb", () => ({
  MongoClient: class {
    constructor(
      readonly uri: string,
      readonly options: unknown
    ) {}

    connect() {
      return connectMock(this);
    }
  },
}));

describe("MongoDB client connection lifecycle", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    delete globalForMongo._mongoClient;
    delete globalForMongo._mongoConnectionPromise;
    vi.stubEnv("MONGODB_URI", "mongodb://localhost/test");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("creates a shared client without connecting during module initialization", async () => {
    const { default: client } = await import(
      "../../../lib/mongodb"
    );

    expect(connectMock).not.toHaveBeenCalled();
    expect(client).toBe(globalForMongo._mongoClient);

    vi.resetModules();
    const { default: reloadedClient } = await import(
      "../../../lib/mongodb"
    );

    expect(reloadedClient).toBe(client);
    expect(connectMock).not.toHaveBeenCalled();
  });

  it("recovers after a failed connection attempt", async () => {
    const error = new Error("Temporary connection failure");
    const { default: client, connectMongoClient } =
      await import("../../../lib/mongodb");

    connectMock
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce(client);

    await expect(connectMongoClient()).rejects.toBe(error);
    await expect(connectMongoClient()).resolves.toBe(client);

    expect(connectMock).toHaveBeenCalledTimes(2);
  });

  it("shares a pending connection across concurrent acquisitions", async () => {
    const { default: client, connectMongoClient } =
      await import("../../../lib/mongodb");

    let resolveConnection: (value: typeof client) => void =
      () => {
        throw new Error("Connection resolver was not initialized");
      };
    connectMock.mockReturnValue(
      new Promise<typeof client>((resolve) => {
        resolveConnection = resolve;
      })
    );

    const first = connectMongoClient();
    const second = connectMongoClient();

    expect(connectMock).toHaveBeenCalledTimes(1);

    resolveConnection(client);

    await expect(
      Promise.all([first, second])
    ).resolves.toEqual([client, client]);
  });
});
