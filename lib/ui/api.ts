/** Browser calls to our own routes, with the server's message when something fails. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export function errorText(raw: string): string {
  try {
    const { error } = JSON.parse(raw) as { error?: { message?: string; hint?: string } };
    if (error?.message) return [error.message, error.hint].filter(Boolean).join(" ");
  } catch {
    // Not our JSON: fall through.
  }
  return raw && raw.length < 300 && !raw.startsWith("<") ? raw : "Something went wrong. Please try again.";
}

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    throw new ApiError("No connection. Check your network and try again.", 0);
  });
  if (!res.ok) throw new ApiError(errorText(await res.text()), res.status);
  return (await res.json()) as T;
}
