import type {
  ClientRequest,
} from "node:http";

import type {
  Socket,
} from "node:net";

export function trackRequestDrainage(
  request: ClientRequest
) {
  let requestClosed = false;

  const activeSockets = new Set<Socket>();

  let resolveDrainage!: () => void;

  const drained = new Promise<void>(
    (resolve) => {
      resolveDrainage = resolve;
    }
  );

  function checkDrainage() {
    if (
      !requestClosed ||
      activeSockets.size > 0
    ) {
      return;
    }

    request.removeListener(
      "socket",
      trackSocket
    );

    resolveDrainage();
  }

  function trackSocket(socket: Socket) {
    if (
      socket.closed ||
      activeSockets.has(socket)
    ) {
      return;
    }

    activeSockets.add(socket);

    socket.once("close", () => {
      activeSockets.delete(socket);

      checkDrainage();
    });
  }

  request.on("socket", trackSocket);

  request.once("close", () => {
    requestClosed = true;

    checkDrainage();
  });

  // Handle a socket that has already
  // been assigned to the request.

  if (request.socket) {
    trackSocket(request.socket);
  }

  return {
    drained,
  };
}