import type { QuestionBox } from "$lib/../types/index.js";

export function boxStatus(box: QuestionBox, canReceive = true): { label: string; tone: "success" | undefined } {
  if (!box.isOpen) return { label: "受付停止", tone: undefined };
  if (!canReceive) return { label: "受付休止中", tone: undefined };
  return { label: "受付中", tone: "success" };
}
