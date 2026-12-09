"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createDebate } from "@/lib/api";
import { rememberId } from "@/lib/history";

const MIN = 10;
const MAX = 4000;

export function NewDebateForm() {
  const router = useRouter();
  const [idea, setIdea] = useState("");
  const [links, setLinks] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const linkList = links.split("\n").map((l) => l.trim()).filter(Boolean);
  const valid = idea.trim().length >= MIN && idea.length <= MAX && linkList.length <= 3;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { id } = await createDebate(idea.trim(), linkList);
      rememberId(id);
      router.push(`/debate/${id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mx-auto flex w-full max-w-2xl flex-col gap-5 p-6">
      <div>
        <h1 className="text-2xl font-semibold">Put an idea in front of the panel</h1>
        <p className="mt-1 text-muted">Marketing, sales, product, team and engineering experts will debate it in two rounds.</p>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Your idea</span>
        <textarea
          value={idea}
          onChange={(e) => setIdea(e.target.value)}
          rows={7}
          maxLength={MAX}
          placeholder="Who is it for, what does it do, how does it make money?"
          className="rounded-lg border border-line bg-surface p-3 outline-none focus:border-accent"
        />
        <span className="text-xs text-muted">{idea.length}/{MAX}</span>
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Links (optional, one per line, max 3)</span>
        <textarea
          value={links}
          onChange={(e) => setLinks(e.target.value)}
          rows={3}
          className="rounded-lg border border-line bg-surface p-3 font-mono text-sm outline-none focus:border-accent"
        />
        {linkList.length > 3 && <span className="text-xs text-bad">Use at most 3 links.</span>}
      </label>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      <button
        type="submit"
        disabled={!valid || busy}
        className="self-start rounded-lg bg-accent px-5 py-2.5 font-medium text-accent-ink disabled:opacity-40"
      >
        {busy ? "Starting…" : "Start debate"}
      </button>
    </form>
  );
}
