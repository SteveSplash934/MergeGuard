import { Badge } from "@/components/ui/badge";

export function RiskBadge({ risk }: { risk: string | null | undefined }) {
  if (!risk) return <Badge variant="outline">Pending</Badge>;
  switch (risk) {
    case "Low":
      return <Badge variant="low">Low</Badge>;
    case "Medium":
      return <Badge variant="medium">Medium</Badge>;
    case "High":
      return <Badge variant="high">High</Badge>;
    case "Critical":
      return <Badge variant="critical">Critical</Badge>;
    default:
      return <Badge variant="outline">{risk}</Badge>;
  }
}

export function AnalysisStatusBadge({ status }: { status: string }) {
  switch (status) {
    case "completed":
      return <Badge variant="low">completed</Badge>;
    case "partial":
      return <Badge variant="warning">partial</Badge>;
    case "delayed":
      return <Badge variant="high">delayed</Badge>;
    case "failed":
      return <Badge variant="destructive">failed</Badge>;
    case "analyzing":
      return <Badge variant="secondary">analyzing</Badge>;
    case "queued":
    default:
      return <Badge variant="outline">{status}</Badge>;
  }
}

export function DeliveryStatusBadge({ status }: { status: string }) {
  switch (status) {
    case "sent":
      return <Badge variant="low">sent</Badge>;
    case "failed":
      return <Badge variant="destructive">failed</Badge>;
    default:
      return <Badge variant="outline">{status}</Badge>;
  }
}
