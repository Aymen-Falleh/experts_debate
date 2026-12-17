import type { ApiDebate } from "./types";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8100";

/** FastAPI sends a string for our own errors and a list of {msg} for validation errors. */
function readable(detail: unknown): string | null {
  if (typeof detail === "string") return detail;
  const msg = Array.isArray(detail) ? detail[0]?.msg : null;
  return typeof msg === "string" ? msg.replace(/^Value error, /, "") : null;
}

/** Browsers only say "Failed to fetch" when the server is unreachable. */
async function request(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new Error("The debate server can't be reached. Check that it is running, then try again.");
  }
}

async function j<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(readable(body.detail) ?? `Request failed (${res.status})`);
  }
  return res.json();
}

export async function createDebate(idea_text: string, links: string[]): Promise<{ id: string }> {
  return j(
    await request(`${API_URL}/api/debates`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ idea_text, links }),
    }),
  );
}

export const resumeDebate = async (id: string) =>
  j<{ id: string }>(await request(`${API_URL}/api/debates/${id}/resume`, { method: "POST" }));

export const getDebate = async (id: string) =>
  j<ApiDebate>(await request(`${API_URL}/api/debates/${id}`, { cache: "no-store" }));

export const listDebates = async (ids: string[]) =>
  ids.length
    ? j<ApiDebate[]>(await request(`${API_URL}/api/debates?ids=${ids.join(",")}`, { cache: "no-store" }))
    : [];

export const speechUrl = (id: string, round: number, index: number) => `${API_URL}/api/debates/${id}/speech/${round}/${index}`;

export const streamUrl = (id: string) => `${API_URL}/api/debates/${id}/stream`;
