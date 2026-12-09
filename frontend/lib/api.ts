import type { ApiDebate } from "./types";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8100";

async function j<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(typeof body.detail === "string" ? body.detail : `Request failed (${res.status})`);
  }
  return res.json();
}

export async function createDebate(idea_text: string, links: string[]): Promise<{ id: string }> {
  return j(
    await fetch(`${API_URL}/api/debates`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ idea_text, links }),
    }),
  );
}

export const getDebate = async (id: string) =>
  j<ApiDebate>(await fetch(`${API_URL}/api/debates/${id}`, { cache: "no-store" }));

export const listDebates = async (ids: string[]) =>
  ids.length
    ? j<ApiDebate[]>(await fetch(`${API_URL}/api/debates?ids=${ids.join(",")}`, { cache: "no-store" }))
    : [];

export const streamUrl = (id: string) => `${API_URL}/api/debates/${id}/stream`;
