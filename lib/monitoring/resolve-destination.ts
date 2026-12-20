import {
  validatePublicUrl,
  UnsafeUrlError,
  isPublicIp,
} from "../security/ssrf";

export type ResolvedDestination = {
  url: URL;
  address: string;
  family: 4 | 6;
};

export async function resolveDestination(
  value: string
): Promise<ResolvedDestination> {
  const destination = await validatePublicUrl(value);

  if (destination.addresses.length === 0) {
    throw new UnsafeUrlError(
      "No destination addresses are available"
    );
  }

  for (const address of destination.addresses) {
    if (
      !isPublicIp(address.address) ||
      (address.family !== 4 && address.family !== 6)
    ) {
      throw new UnsafeUrlError(
        "Destination contains an unsafe address"
      );
    }
  }

  const selectedAddress =
    destination.addresses.find(
      (address) => address.family === 4
    ) ?? destination.addresses[0];

  return {
    url: new URL(destination.url),
    address: selectedAddress.address,
    family: selectedAddress.family as 4 | 6,
  };
}