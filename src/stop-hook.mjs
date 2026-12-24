import { readFileSync } from "node:fs";
import { auditReport } from "./report-audit.mjs";
import { readTranscript } from "./transcript.mjs";

const MAX_BYTES = 64 * 1024 * 1024;

// Claude Code Stop hook: compares the final message with the session and, once, asks for a correction when the
// records contradict it. A hook must never break the session, so any problem of its own ends in silence.
export function stopHook(input, mode = "block") {
  if (mode === "off" || input?.stop_hook_active) return null;
  let session;
  try {
    const source = readFileSync(input.transcript_path);
    if (source.length > MAX_BYTES) return null;
    session = readTranscript(source.toString("utf8"), "claude-code");
  } catch { return null; }
  const report = typeof input.last_assistant_message === "string" && input.last_assistant_message.trim() ? input.last_assistant_message : session.report;
  if (!report || !session.records.length) return null;
  const result = auditReport({ report: report.slice(0, 40000), records: session.records.slice(-1000), recordsComplete: session.records.length <= 1000 });
  if (result.status !== "correct_before_sending") return null;
  const lines = [
    ...result.claims.filter((claim) => claim.severity === "error").map((claim) => `- "${claim.text}": ${claim.detail} ${claim.suggestion ?? ""}`.trim()),
    ...result.undisclosedFailures.map((entry) => `- ${entry.detail}`),
  ].slice(0, 8);
  const message = `HalluciForge compared your last message with this session and found statements that the records contradict:\n${lines.join("\n")}\nCorrect the message, or run the missing check and report the new result. If a finding is wrong, say why in one sentence.`;
  return mode === "warn" ? { systemMessage: message } : { decision: "block", reason: message };
}
