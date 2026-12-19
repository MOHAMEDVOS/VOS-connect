import { usePublicConfig } from "../hooks/usePublicConfig";
import { intentLabel } from "../lib/transcript";
import { Pill } from "./ui/Pill";

/** The AI's read of a call's intent, labelled by the server. */
export default function IntentPill({ intent, className }: { intent: string; className?: string }) {
  const labels = usePublicConfig()?.intent_labels;
  return <Pill className={className}>{intentLabel(labels, intent)}</Pill>;
}
