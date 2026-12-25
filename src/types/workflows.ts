export type WorkflowActionId =
  | "toggle_expand"
  | "open_media_tab"
  | "open_notifications_tab"
  | "open_settings_tab";

export interface WorkflowActionEnvelope {
  id: WorkflowActionId;
  args?: Record<string, unknown>;
  source: "tray" | "ui";
  timestamp: number;
}
