import type { LookupFunction } from "node:net";

import type {
  ResolvedDestination,
} from "./resolve-destination";

export function createPinnedLookup(
  destination: ResolvedDestination
): LookupFunction {
  const expectedHostname = destination.url.hostname
    .replace(/^\[|\]$/g, "")
    .toLowerCase();

  return (hostname, options, callback) => {
    const normalizedHostname = hostname
      .replace(/^\[|\]$/g, "")
      .toLowerCase();

    if (normalizedHostname !== expectedHostname) {
      const error = Object.assign(
        new Error("Unexpected destination hostname"),
        { code: "EACCES" }
      );

      callback(error, "", 0);
      return;
    }

    if (
      options.family &&
      options.family !== destination.family
    ) {
      const error = Object.assign(
        new Error("Unexpected address family"),
        { code: "EACCES" }
      );

      callback(error, "", 0);
      return;
    }

    if (options.all) {
      callback(null, [
        {
          address: destination.address,
          family: destination.family,
        },
      ]);

      return;
    }

    callback(
      null,
      destination.address,
      destination.family
    );
  };
}