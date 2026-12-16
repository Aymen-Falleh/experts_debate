import type { Metadata } from "next";
import { NewDebateForm } from "@/components/NewDebateForm";

export const metadata: Metadata = { title: "New debate | Experts Debate" };

export default function NewPage() {
  return <NewDebateForm />;
}
