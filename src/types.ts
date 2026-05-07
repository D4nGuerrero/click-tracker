export type TrackerKind = "mouse" | "keyboard";

export interface MouseSessionStats {
  left: number;
  right: number;
  middle: number;
  back: number;
  forward: number;
  total: number;
}

export interface KeyCount {
  key: string;
  count: number;
}

export interface KeyboardSessionStats {
  total: number;
  unique_keys: number;
  top_keys: KeyCount[];
  keys: KeyCount[];
}

export interface SessionSnapshot {
  mouse: MouseSessionStats;
  keyboard: KeyboardSessionStats;
}

export interface KeyVisualEvent {
  key: string;
  pressed: boolean;
}

export interface MouseHistoryRow {
  date: string;
  left: number;
  right: number;
  middle: number;
  back: number;
  forward: number;
  total: number;
}

export interface KeyboardHistoryRow {
  date: string;
  total: number;
  unique_keys: number;
  top_key: string;
  top_key_count: number;
}

export interface MouseLifetimeStats {
  total_clicks: number;
  total_days: number;
  avg_per_day: number;
  avg_per_hour: number;
  left_pct: number;
  right_pct: number;
  middle_pct: number;
  back_pct: number;
  forward_pct: number;
  peak_hour: number;
  hourly_distribution: number[];
}

export interface KeyboardLifetimeStats {
  today_keys: number;
  yesterday_keys: number;
  total_keys: number;
  total_days: number;
  avg_per_day: number;
  avg_per_hour: number;
  peak_hour: number;
  hourly_distribution: number[];
  unique_keys: number;
  top_keys: KeyCount[];
  top_combos: KeyCount[];
}

export interface AppSettings {
  autostart: boolean;
  pause_hotkey: string;
  data_retention_days: number;
  minimize_to_tray: boolean;
}
