import type { ReportPayloadV1, RiskSeverity } from "@/lib/analysis/schema";

function escapeHtml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Render release brief HTML & text without any raw code excerpts (ADR-017).
 */
export function buildReportEmailContent(input: {
  repoFullName: string;
  prNumber: number;
  prTitle: string;
  prUrl: string;
  reportUrl: string;
  overallRisk: RiskSeverity;
  isPartial: boolean;
  payload: ReportPayloadV1;
}): { subject: string; html: string; text: string } {
  const subject = `[MergeGuard][${input.overallRisk}] ${input.repoFullName} #${input.prNumber}: ${input.prTitle}`;

  const findingsHtml = input.payload.findings.slice(0, 6).map(
    (f) =>
      `<li><strong>[${escapeHtml(f.severity)}] ${escapeHtml(f.category)}</strong> — <code>${escapeHtml(f.file_path)}:${f.start_line}-${f.end_line}</code>${
        f.uncertain ? " <em>(Uncertain)</em>" : ""
      }<br/>${escapeHtml(f.explanation)}<br/><strong>Action:</strong> ${escapeHtml(f.recommended_action)}</li>`
  );

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 640px; margin: 0 auto; color: #111827;">
      <h2>MergeGuard Post-Merge Brief — ${escapeHtml(input.repoFullName)} #${input.prNumber}</h2>
      <p><strong>Overall Risk:</strong> ${escapeHtml(input.overallRisk)}${input.isPartial ? " (Partial Analysis)" : ""}</p>
      <p>${escapeHtml(input.payload.plain_english_summary)}</p>
      <h3>Stakeholder Release Notes</h3>
      <p>${escapeHtml(input.payload.stakeholder_release_notes)}</p>
      <h3>Key Findings</h3>
      ${findingsHtml.length > 0 ? `<ul>${findingsHtml.join("")}</ul>` : "<p>No high-signal findings detected.</p>"}
      <p>
        <a href="${escapeHtml(input.reportUrl)}">View Full Report in MergeGuard</a> &middot;
        <a href="${escapeHtml(input.prUrl)}">View Pull Request on GitHub</a>
      </p>
    </div>
  `.trim();

  const text = [
    `MergeGuard Post-Merge Brief: ${input.repoFullName} #${input.prNumber}`,
    `Overall Risk: ${input.overallRisk}${input.isPartial ? " (Partial Analysis)" : ""}`,
    "",
    input.payload.plain_english_summary,
    "",
    "Stakeholder Release Notes:",
    input.payload.stakeholder_release_notes,
    "",
    `Full Report: ${input.reportUrl}`,
    `GitHub PR: ${input.prUrl}`,
  ].join("\n");

  return { subject, html, text };
}
