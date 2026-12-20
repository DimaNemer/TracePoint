export type EmailMessage = {
  notificationId: string;
  to: string;
  subject: string;
  text: string;
  signal: AbortSignal;
};

export type EmailTransport = (
  message: EmailMessage
) => Promise<void>;

export class EmailDeliveryError extends Error {
  constructor(
    public readonly retryable: boolean
  ) {
    super("Email delivery failed");

    this.name = "EmailDeliveryError";
  }
}

export function createResendTransport(
  apiKey: string,
  from: string
): EmailTransport {
  if (!apiKey.trim() || !from.trim()) {
    throw new Error(
      "Email provider configuration is missing"
    );
  }

  return async (message) => {
    let response: Response;

    try {
      response = await fetch(
        "https://api.resend.com/emails",
        {
          method: "POST",

          redirect: "error",

          headers: {
            Authorization: `Bearer ${apiKey}`,

            "Content-Type": "application/json",

            "Idempotency-Key":
              `tracepoint/${message.notificationId}`,
          },

          body: JSON.stringify({
            from,

            to: [message.to],

            subject: message.subject,

            text: message.text,
          }),

          signal: AbortSignal.any([
            message.signal,
            AbortSignal.timeout(8000),
          ]),
        }
      );
    } catch {
      throw new EmailDeliveryError(true);
    }

    await response.body
      ?.cancel()
      .catch(() => {});

    if (!response.ok) {
      const retryable =
        response.status === 408 ||
        response.status === 409 ||
        response.status === 429 ||
        response.status >= 500;

      throw new EmailDeliveryError(
        retryable
      );
    }
  };
}