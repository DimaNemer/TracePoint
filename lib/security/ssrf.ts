import { lookup } from "node:dns/promises";
import ipaddr from "ipaddr.js";

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

const BLOCKED_IPV4_RANGES = [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.88.99.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/4",
  "240.0.0.0/4",
].map((range) => ipaddr.IPv4.parseCIDR(range));

const GLOBAL_IPV6_RANGE =
  ipaddr.IPv6.parseCIDR("2000::/3");

const BLOCKED_IPV6_RANGES = [
  "2001::/23",
  "2001:db8::/32",
  "2002::/16",
  "3fff::/20",
].map((range) => ipaddr.IPv6.parseCIDR(range));

export function isPublicIp(address: string): boolean {
  try {
    const parsed = ipaddr.parse(address);

    if (parsed instanceof ipaddr.IPv4) {
      return (
        parsed.range() === "unicast" &&
        !BLOCKED_IPV4_RANGES.some(
          ([network, prefix]) =>
            parsed.match(network, prefix)
        )
      );
    }

    if (parsed.isIPv4MappedAddress()) {
      return isPublicIp(
        parsed.toIPv4Address().toString()
      );
    }

    return (
      parsed.range() === "unicast" &&
      parsed.match(
        GLOBAL_IPV6_RANGE[0],
        GLOBAL_IPV6_RANGE[1]
      ) &&
      !BLOCKED_IPV6_RANGES.some(
        ([network, prefix]) =>
          parsed.match(network, prefix)
      )
    );
  } catch {
    return false;
  }
}

export async function validatePublicUrl(value: string) {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new UnsafeUrlError("Invalid URL");
  }

  // Allow HTTPS only
  if (url.protocol !== "https:") {
    throw new UnsafeUrlError("Only HTTPS URLs are allowed");
  }

  // Block embedded credentials
  if (url.username || url.password) {
    throw new UnsafeUrlError(
      "URLs containing credentials are not allowed"
    );
  }

  // Restrict requests to the standard HTTPS port
  if (url.port && url.port !== "443") {
    throw new UnsafeUrlError(
      "Only the standard HTTPS port is allowed"
    );
  }
if (url.href.includes("#")) {
  throw new UnsafeUrlError(
    "URL fragments are not allowed"
  );
}
  const hostname = url.hostname
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "")
    .toLowerCase();

  // Block local hostnames
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    !hostname
  ) {
    throw new UnsafeUrlError(
      "Local hostnames are not allowed"
    );
  }

  // Handle direct IP addresses
  if (ipaddr.isValid(hostname)) {
    if (!isPublicIp(hostname)) {
      throw new UnsafeUrlError(
        "Non-public IP addresses are not allowed"
      );
    }

    return {
      url: url.toString(),
      addresses: [
        {
          address: hostname,
          family: ipaddr.parse(hostname).kind() === "ipv4"
            ? 4
            : 6,
        },
      ],
    };
  }

  // Resolve domain to IP addresses
 const addresses = await lookup(hostname, {
  all: true,
  verbatim: true,
}).catch((error: unknown) => {
  const code = (error as NodeJS.ErrnoException)?.code;

  if (code === "ENOTFOUND" || code === "ENODATA") {
    throw new UnsafeUrlError(
      "Hostname could not be resolved"
    );
  }

  if (code === "EAI_AGAIN") {
    throw new UnsafeUrlError(
      "DNS resolution temporarily unavailable. Please try again."
    );
  }

  throw error;
});

  if (addresses.length === 0) {
    throw new UnsafeUrlError(
      "Hostname could not be resolved"
    );
  }

  // Reject if any resolved IP is unsafe
  if (
    addresses.some(
      ({ address }) => !isPublicIp(address)
    )
  ) {
    throw new UnsafeUrlError(
      "Hostname resolves to a non-public IP address"
    );
  }

  return {
    url: url.toString(),
    addresses,
  };
}