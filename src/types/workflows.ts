export type WorkflowActionId =
  | "toggle_expand"
  | "open_media_tab"
  | "open_notifications_tab"
  | "open_settings_tab"
  | "open_pet_tab"
  | "toggle_desktop_pet";

export interface WorkflowActionEnvelope {
  id: WorkflowActionId;
  args?: Record<string, unknown>;
  source: "tray" | "ui";
  timestamp: number;
}
