use std::{
    collections::{HashMap, HashSet},
    env,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc, Mutex, OnceLock,
    },
    thread,
    time::{Duration as StdDuration, Instant},
};

use chrono::{Duration, Local, Timelike};
use csv::Writer;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::{
    menu::MenuBuilder,
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutEvent, ShortcutState};

#[cfg(target_os = "windows")]
use windows::Win32::{
    Foundation::{LPARAM, LRESULT, WPARAM},
    System::LibraryLoader::GetModuleHandleW,
    UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, VK_CONTROL, VK_LCONTROL, VK_LMENU, VK_LSHIFT, VK_LWIN, VK_MENU,
        VK_RCONTROL, VK_RMENU, VK_RSHIFT, VK_RWIN, VK_SHIFT,
    },
    UI::WindowsAndMessaging::{
        CallNextHookEx, DispatchMessageW, GetMessageW, HC_ACTION, HHOOK, KBDLLHOOKSTRUCT, MSG,
        MSLLHOOKSTRUCT, SetWindowsHookExW, TranslateMessage, UnhookWindowsHookEx, WH_KEYBOARD_LL,
        WH_MOUSE_LL, WM_KEYDOWN, WM_KEYUP, WM_LBUTTONDOWN, WM_MBUTTONDOWN, WM_RBUTTONDOWN,
        WM_SYSKEYDOWN, WM_SYSKEYUP, WM_XBUTTONDOWN,
    },
};

const APP_TITLE: &str = "ClickPulse";
const TRAY_ID: &str = "main";
const EVENT_SESSION_UPDATE: &str = "session-update";
const EVENT_KEY_VISUAL: &str = "key-visual";
const EVENT_TRACKING_PAUSED: &str = "tracking-paused";
const EVENT_SESSION_RESET: &str = "session-reset";
const EVENT_SETTINGS_UPDATED: &str = "settings-updated";
const EVENT_WINDOW_VISIBILITY: &str = "window-visibility";
const MENU_TOGGLE_WINDOW: &str = "toggle_window";
const MENU_TOGGLE_TRACKING: &str = "toggle_tracking";
const MENU_RESET_SESSION: &str = "reset_session";
const MENU_QUIT: &str = "quit";

type AppResult<T> = Result<T, String>;

#[derive(Debug, Clone, Copy)]
enum MouseButtonKind {
    Left,
    Right,
    Middle,
    Back,
    Forward,
}

#[derive(Debug, Clone)]
enum InputEvent {
    Mouse(MouseButtonKind),
    Keyboard { key: String, combo: Option<String> },
    KeyboardVisual { key: String, pressed: bool },
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct MouseSessionStats {
    left: u64,
    right: u64,
    middle: u64,
    back: u64,
    forward: u64,
    total: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct KeyCount {
    key: String,
    count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct KeyboardSessionStats {
    total: u64,
    unique_keys: u64,
    top_keys: Vec<KeyCount>,
    keys: Vec<KeyCount>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct SessionSnapshot {
    mouse: MouseSessionStats,
    keyboard: KeyboardSessionStats,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct KeyVisualEvent {
    key: String,
    pressed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct MouseDailyAggregate {
    date: String,
    left: u64,
    right: u64,
    middle: u64,
    back: u64,
    forward: u64,
    total: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct KeyboardDailyAggregate {
    date: String,
    total: u64,
    unique_keys: u64,
    top_key: String,
    top_key_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct MouseLifetimeStats {
    total_clicks: u64,
    total_days: u64,
    avg_per_day: f64,
    avg_per_hour: f64,
    left_pct: f64,
    right_pct: f64,
    middle_pct: f64,
    back_pct: f64,
    forward_pct: f64,
    peak_hour: u32,
    hourly_distribution: Vec<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct KeyboardLifetimeStats {
    today_keys: u64,
    yesterday_keys: u64,
    total_keys: u64,
    total_days: u64,
    avg_per_day: f64,
    avg_per_hour: f64,
    peak_hour: u32,
    hourly_distribution: Vec<u64>,
    unique_keys: u64,
    top_keys: Vec<KeyCount>,
    top_combos: Vec<KeyCount>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct AppSettings {
    autostart: bool,
    pause_hotkey: String,
    data_retention_days: u32,
    minimize_to_tray: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            autostart: true,
            pause_hotkey: "F8".to_string(),
            data_retention_days: 36500,
            minimize_to_tray: true,
        }
    }
}

struct Database {
    connection: Mutex<Connection>,
}

struct DateFilter {
    clause: String,
    params: Vec<String>,
}

impl Database {
    fn new(path: &Path) -> AppResult<Self> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|err| err.to_string())?;
        }

        let connection = Connection::open(path).map_err(|err| err.to_string())?;
        connection
            .execute_batch(
                "
                PRAGMA journal_mode = WAL;
                PRAGMA synchronous = NORMAL;
                PRAGMA temp_store = MEMORY;
                ",
            )
            .map_err(|err| err.to_string())?;
        let db = Self {
            connection: Mutex::new(connection),
        };
        db.init()?;
        Ok(db)
    }

    fn init(&self) -> AppResult<()> {
        let connection = self.connection.lock().map_err(|err| err.to_string())?;
        connection
            .execute_batch(
                "
                CREATE TABLE IF NOT EXISTS daily_stats (
                    date TEXT PRIMARY KEY,
                    left_clicks INTEGER NOT NULL DEFAULT 0,
                    right_clicks INTEGER NOT NULL DEFAULT 0,
                    middle_clicks INTEGER NOT NULL DEFAULT 0,
                    back_clicks INTEGER NOT NULL DEFAULT 0,
                    forward_clicks INTEGER NOT NULL DEFAULT 0,
                    total_clicks INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS hourly_stats (
                    date TEXT NOT NULL,
                    hour INTEGER NOT NULL,
                    total_clicks INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (date, hour)
                );

                CREATE TABLE IF NOT EXISTS keyboard_daily_stats (
                    date TEXT NOT NULL,
                    key_name TEXT NOT NULL,
                    total_count INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (date, key_name)
                );

                CREATE TABLE IF NOT EXISTS keyboard_hourly_stats (
                    date TEXT NOT NULL,
                    hour INTEGER NOT NULL,
                    total_count INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (date, hour)
                );

                CREATE TABLE IF NOT EXISTS keyboard_combo_stats (
                    date TEXT NOT NULL,
                    combo_name TEXT NOT NULL,
                    total_count INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (date, combo_name)
                );
                ",
            )
            .map_err(|err| err.to_string())?;
        ensure_column(&connection, "daily_stats", "back_clicks", "INTEGER NOT NULL DEFAULT 0")?;
        ensure_column(
            &connection,
            "daily_stats",
            "forward_clicks",
            "INTEGER NOT NULL DEFAULT 0",
        )?;
        Ok(())
    }

    fn record_mouse_click(
        &self,
        button: MouseButtonKind,
        date: &str,
        hour: u32,
    ) -> AppResult<()> {
        let connection = self.connection.lock().map_err(|err| err.to_string())?;

        let (left, right, middle, back, forward) = match button {
            MouseButtonKind::Left => (1_i64, 0_i64, 0_i64, 0_i64, 0_i64),
            MouseButtonKind::Right => (0_i64, 1_i64, 0_i64, 0_i64, 0_i64),
            MouseButtonKind::Middle => (0_i64, 0_i64, 1_i64, 0_i64, 0_i64),
            MouseButtonKind::Back => (0_i64, 0_i64, 0_i64, 1_i64, 0_i64),
            MouseButtonKind::Forward => (0_i64, 0_i64, 0_i64, 0_i64, 1_i64),
        };

        connection
            .prepare_cached(
                "
                INSERT INTO daily_stats (
                    date,
                    left_clicks,
                    right_clicks,
                    middle_clicks,
                    back_clicks,
                    forward_clicks,
                    total_clicks
                )
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)
                ON CONFLICT(date) DO UPDATE SET
                    left_clicks = left_clicks + excluded.left_clicks,
                    right_clicks = right_clicks + excluded.right_clicks,
                    middle_clicks = middle_clicks + excluded.middle_clicks,
                    back_clicks = back_clicks + excluded.back_clicks,
                    forward_clicks = forward_clicks + excluded.forward_clicks,
                    total_clicks = total_clicks + 1
                ",
            )
            .map_err(|err| err.to_string())?
            .execute(params![date, left, right, middle, back, forward])
            .map_err(|err| err.to_string())?;

        connection
            .prepare_cached(
                "
                INSERT INTO hourly_stats (date, hour, total_clicks)
                VALUES (?1, ?2, 1)
                ON CONFLICT(date, hour) DO UPDATE SET
                    total_clicks = total_clicks + 1
                ",
            )
            .map_err(|err| err.to_string())?
            .execute(params![date, i64::from(hour)])
            .map_err(|err| err.to_string())?;

        Ok(())
    }

    fn record_key_press(
        &self,
        key: &str,
        combo: Option<&str>,
        date: &str,
        hour: u32,
    ) -> AppResult<()> {
        let connection = self.connection.lock().map_err(|err| err.to_string())?;

        connection
            .prepare_cached(
                "
                INSERT INTO keyboard_daily_stats (date, key_name, total_count)
                VALUES (?1, ?2, 1)
                ON CONFLICT(date, key_name) DO UPDATE SET
                    total_count = total_count + 1
                ",
            )
            .map_err(|err| err.to_string())?
            .execute(params![date, key])
            .map_err(|err| err.to_string())?;

        connection
            .prepare_cached(
                "
                INSERT INTO keyboard_hourly_stats (date, hour, total_count)
                VALUES (?1, ?2, 1)
                ON CONFLICT(date, hour) DO UPDATE SET
                    total_count = total_count + 1
                ",
            )
            .map_err(|err| err.to_string())?
            .execute(params![date, i64::from(hour)])
            .map_err(|err| err.to_string())?;

        if let Some(combo) = combo {
            connection
                .prepare_cached(
                    "
                    INSERT INTO keyboard_combo_stats (date, combo_name, total_count)
                    VALUES (?1, ?2, 1)
                    ON CONFLICT(date, combo_name) DO UPDATE SET
                        total_count = total_count + 1
                    ",
                )
                .map_err(|err| err.to_string())?
                .execute(params![date, combo])
                .map_err(|err| err.to_string())?;
        }

        Ok(())
    }

    fn get_mouse_history(
        &self,
        days: Option<u32>,
        start_date: Option<String>,
        end_date: Option<String>,
    ) -> AppResult<Vec<MouseDailyAggregate>> {
        let connection = self.connection.lock().map_err(|err| err.to_string())?;
        let filter = build_date_filter(days, start_date.as_deref(), end_date.as_deref(), "date");
        let query = format!(
            "
                SELECT
                    date,
                    left_clicks,
                    right_clicks,
                    middle_clicks,
                    back_clicks,
                    forward_clicks,
                    total_clicks
                FROM daily_stats
                {}
                ORDER BY date ASC
            ",
            filter.clause
        );

        let mut statement = connection
            .prepare(&query)
            .map_err(|err| err.to_string())?;

        let rows = statement
            .query_map(params_from_iter(filter.params.iter()), |row| {
                Ok(MouseDailyAggregate {
                    date: row.get(0)?,
                    left: row.get::<_, i64>(1)? as u64,
                    right: row.get::<_, i64>(2)? as u64,
                    middle: row.get::<_, i64>(3)? as u64,
                    back: row.get::<_, i64>(4)? as u64,
                    forward: row.get::<_, i64>(5)? as u64,
                    total: row.get::<_, i64>(6)? as u64,
                })
            })
            .map_err(|err| err.to_string())?;

        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    fn get_keyboard_history(
        &self,
        days: Option<u32>,
        start_date: Option<String>,
        end_date: Option<String>,
    ) -> AppResult<Vec<KeyboardDailyAggregate>> {
        let connection = self.connection.lock().map_err(|err| err.to_string())?;
        let filter = build_date_filter(days, start_date.as_deref(), end_date.as_deref(), "k.date");

        let mut statement = connection
            .prepare(&format!(
                "
                SELECT
                    k.date,
                    SUM(k.total_count) AS total,
                    COUNT(*) AS unique_keys,
                    (
                        SELECT i.key_name
                        FROM keyboard_daily_stats i
                        WHERE i.date = k.date
                        ORDER BY i.total_count DESC, i.key_name ASC
                        LIMIT 1
                    ) AS top_key,
                    (
                        SELECT i.total_count
                        FROM keyboard_daily_stats i
                        WHERE i.date = k.date
                        ORDER BY i.total_count DESC, i.key_name ASC
                        LIMIT 1
                    ) AS top_key_count
                FROM keyboard_daily_stats k
                {}
                GROUP BY k.date
                ORDER BY k.date ASC
                ",
                filter.clause
            ))
            .map_err(|err| err.to_string())?;

        let rows = statement
            .query_map(params_from_iter(filter.params.iter()), |row| {
                Ok(KeyboardDailyAggregate {
                    date: row.get(0)?,
                    total: row.get::<_, i64>(1)? as u64,
                    unique_keys: row.get::<_, i64>(2)? as u64,
                    top_key: row.get::<_, String>(3).unwrap_or_else(|_| "—".to_string()),
                    top_key_count: row.get::<_, i64>(4).unwrap_or(0) as u64,
                })
            })
            .map_err(|err| err.to_string())?;

        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    fn get_mouse_lifetime_stats(&self) -> AppResult<MouseLifetimeStats> {
        let (totals, active_hours) = {
            let connection = self.connection.lock().map_err(|err| err.to_string())?;
            let totals = connection
                .query_row(
                    "
                    SELECT
                        COALESCE(SUM(left_clicks), 0),
                        COALESCE(SUM(right_clicks), 0),
                        COALESCE(SUM(middle_clicks), 0),
                        COALESCE(SUM(back_clicks), 0),
                        COALESCE(SUM(forward_clicks), 0),
                        COUNT(*)
                    FROM daily_stats
                    ",
                    [],
                    |row| {
                        Ok((
                            row.get::<_, i64>(0)? as u64,
                            row.get::<_, i64>(1)? as u64,
                            row.get::<_, i64>(2)? as u64,
                            row.get::<_, i64>(3)? as u64,
                            row.get::<_, i64>(4)? as u64,
                            row.get::<_, i64>(5)? as u64,
                        ))
                    },
                )
                .map_err(|err| err.to_string())?;
            let active_hours = connection
                .query_row("SELECT COUNT(*) FROM hourly_stats", [], |row| row.get::<_, i64>(0))
                .map_err(|err| err.to_string())? as u64;
            (totals, active_hours)
        };

        let total_clicks = totals.0 + totals.1 + totals.2 + totals.3 + totals.4;
        let total_days = totals.5;
        let hourly_distribution = self.read_hourly_distribution("hourly_stats", "total_clicks")?;
        let peak_hour = peak_hour(&hourly_distribution);

        Ok(MouseLifetimeStats {
            total_clicks,
            total_days,
            avg_per_day: average(total_clicks, total_days),
            avg_per_hour: average(total_clicks, active_hours),
            left_pct: percentage(totals.0, total_clicks),
            right_pct: percentage(totals.1, total_clicks),
            middle_pct: percentage(totals.2, total_clicks),
            back_pct: percentage(totals.3, total_clicks),
            forward_pct: percentage(totals.4, total_clicks),
            peak_hour,
            hourly_distribution,
        })
    }

    fn get_keyboard_lifetime_stats(&self) -> AppResult<KeyboardLifetimeStats> {
        let (totals, active_hours, today_keys, yesterday_keys) = {
            let connection = self.connection.lock().map_err(|err| err.to_string())?;
            let totals = connection
                .query_row(
                    "
                    SELECT
                        COALESCE(SUM(total_count), 0),
                        COUNT(DISTINCT date),
                        COUNT(DISTINCT key_name)
                    FROM keyboard_daily_stats
                    ",
                    [],
                    |row| {
                        Ok((
                            row.get::<_, i64>(0)? as u64,
                            row.get::<_, i64>(1)? as u64,
                            row.get::<_, i64>(2)? as u64,
                        ))
                    },
                )
                .map_err(|err| err.to_string())?;
            let active_hours = connection
                .query_row("SELECT COUNT(*) FROM keyboard_hourly_stats", [], |row| row.get::<_, i64>(0))
                .map_err(|err| err.to_string())? as u64;
            let today = Local::now().date_naive().format("%Y-%m-%d").to_string();
            let yesterday = (Local::now().date_naive() - Duration::days(1))
                .format("%Y-%m-%d")
                .to_string();
            let today_keys = connection
                .query_row(
                    "SELECT COALESCE(SUM(total_count), 0) FROM keyboard_daily_stats WHERE date = ?1",
                    params![today],
                    |row| row.get::<_, i64>(0),
                )
                .map_err(|err| err.to_string())? as u64;
            let yesterday_keys = connection
                .query_row(
                    "SELECT COALESCE(SUM(total_count), 0) FROM keyboard_daily_stats WHERE date = ?1",
                    params![yesterday],
                    |row| row.get::<_, i64>(0),
                )
                .map_err(|err| err.to_string())? as u64;
            (totals, active_hours, today_keys, yesterday_keys)
        };

        let hourly_distribution = self.read_hourly_distribution("keyboard_hourly_stats", "total_count")?;
        let top_keys = self.get_keyboard_heatmap(None, None, None)?;
        let top_combos = self.get_keyboard_combos(None, None, None)?;

        Ok(KeyboardLifetimeStats {
            today_keys,
            yesterday_keys,
            total_keys: totals.0,
            total_days: totals.1,
            avg_per_day: average(totals.0, totals.1),
            avg_per_hour: average(totals.0, active_hours),
            peak_hour: peak_hour(&hourly_distribution),
            hourly_distribution,
            unique_keys: totals.2,
            top_keys: top_keys.into_iter().take(12).collect(),
            top_combos: top_combos.into_iter().take(12).collect(),
        })
    }

    fn get_keyboard_heatmap(
        &self,
        days: Option<u32>,
        start_date: Option<String>,
        end_date: Option<String>,
    ) -> AppResult<Vec<KeyCount>> {
        let connection = self.connection.lock().map_err(|err| err.to_string())?;
        let filter = build_date_filter(days, start_date.as_deref(), end_date.as_deref(), "date");

        let mut statement = connection
            .prepare(&format!(
                "
                SELECT key_name, SUM(total_count) AS total
                FROM keyboard_daily_stats
                {}
                GROUP BY key_name
                ORDER BY total DESC, key_name ASC
                ",
                filter.clause
            ))
            .map_err(|err| err.to_string())?;

        let rows = statement
            .query_map(params_from_iter(filter.params.iter()), |row| {
                Ok(KeyCount {
                    key: row.get(0)?,
                    count: row.get::<_, i64>(1)? as u64,
                })
            })
            .map_err(|err| err.to_string())?;

        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    fn get_keyboard_combos(
        &self,
        days: Option<u32>,
        start_date: Option<String>,
        end_date: Option<String>,
    ) -> AppResult<Vec<KeyCount>> {
        let connection = self.connection.lock().map_err(|err| err.to_string())?;
        let filter = build_date_filter(days, start_date.as_deref(), end_date.as_deref(), "date");

        let mut statement = connection
            .prepare(&format!(
                "
                SELECT combo_name, SUM(total_count) AS total
                FROM keyboard_combo_stats
                {}
                GROUP BY combo_name
                ORDER BY total DESC, combo_name ASC
                ",
                filter.clause
            ))
            .map_err(|err| err.to_string())?;

        let rows = statement
            .query_map(params_from_iter(filter.params.iter()), |row| {
                Ok(KeyCount {
                    key: row.get(0)?,
                    count: row.get::<_, i64>(1)? as u64,
                })
            })
            .map_err(|err| err.to_string())?;

        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    fn read_hourly_distribution(&self, table: &str, column: &str) -> AppResult<Vec<u64>> {
        let connection = self.connection.lock().map_err(|err| err.to_string())?;
        let mut hourly_distribution = vec![0_u64; 24];

        let query = format!(
            "SELECT hour, COALESCE(SUM({}), 0) FROM {} GROUP BY hour ORDER BY hour ASC",
            column, table
        );
        let mut statement = connection.prepare(&query).map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok((row.get::<_, i64>(0)? as usize, row.get::<_, i64>(1)? as u64))
            })
            .map_err(|err| err.to_string())?;

        for row in rows {
            let (hour, total) = row.map_err(|err| err.to_string())?;
            if hour < hourly_distribution.len() {
                hourly_distribution[hour] = total;
            }
        }

        Ok(hourly_distribution)
    }

    fn apply_retention(&self, days: u32) -> AppResult<()> {
        let connection = self.connection.lock().map_err(|err| err.to_string())?;
        if days == 0 {
            connection.execute("DELETE FROM daily_stats", []).map_err(|err| err.to_string())?;
            connection.execute("DELETE FROM hourly_stats", []).map_err(|err| err.to_string())?;
            connection
                .execute("DELETE FROM keyboard_daily_stats", [])
                .map_err(|err| err.to_string())?;
            connection
                .execute("DELETE FROM keyboard_hourly_stats", [])
                .map_err(|err| err.to_string())?;
            connection
                .execute("DELETE FROM keyboard_combo_stats", [])
                .map_err(|err| err.to_string())?;
            return Ok(());
        }

        let cutoff = cutoff_string(days);
        connection
            .execute("DELETE FROM daily_stats WHERE date < ?1", params![&cutoff])
            .map_err(|err| err.to_string())?;
        connection
            .execute("DELETE FROM hourly_stats WHERE date < ?1", params![&cutoff])
            .map_err(|err| err.to_string())?;
        connection
            .execute("DELETE FROM keyboard_daily_stats WHERE date < ?1", params![&cutoff])
            .map_err(|err| err.to_string())?;
        connection
            .execute("DELETE FROM keyboard_hourly_stats WHERE date < ?1", params![&cutoff])
            .map_err(|err| err.to_string())?;
        connection
            .execute("DELETE FROM keyboard_combo_stats WHERE date < ?1", params![&cutoff])
            .map_err(|err| err.to_string())?;
        Ok(())
    }

    fn export_csv(&self, export_dir: &Path, days: Option<u32>) -> AppResult<PathBuf> {
        fs::create_dir_all(export_dir).map_err(|err| err.to_string())?;

        let now = Local::now();
        let file_name = format!("clickpulse-export-{}.csv", now.format("%Y%m%d-%H%M%S"));
        let path = export_dir.join(file_name);
        let connection = self.connection.lock().map_err(|err| err.to_string())?;
        let cutoff = days.map(cutoff_string);

        let mut writer = Writer::from_path(&path).map_err(|err| err.to_string())?;
        writer
            .write_record(["tracker", "date", "item", "count"])
            .map_err(|err| err.to_string())?;

        {
            let query = if cutoff.is_some() {
                "
                SELECT date, left_clicks, right_clicks, middle_clicks
                , back_clicks, forward_clicks
                FROM daily_stats
                WHERE date >= ?1
                ORDER BY date ASC
                "
            } else {
                "
                SELECT date, left_clicks, right_clicks, middle_clicks
                , back_clicks, forward_clicks
                FROM daily_stats
                ORDER BY date ASC
                "
            };

            let mut statement = connection.prepare(query).map_err(|err| err.to_string())?;
            let rows = if let Some(cutoff) = &cutoff {
                statement
                    .query_map(params![cutoff], |row| {
                        Ok((
                            row.get::<_, String>(0)?,
                            row.get::<_, i64>(1)? as u64,
                            row.get::<_, i64>(2)? as u64,
                            row.get::<_, i64>(3)? as u64,
                            row.get::<_, i64>(4)? as u64,
                            row.get::<_, i64>(5)? as u64,
                        ))
                    })
                    .map_err(|err| err.to_string())?
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|err| err.to_string())?
            } else {
                statement
                    .query_map([], |row| {
                        Ok((
                            row.get::<_, String>(0)?,
                            row.get::<_, i64>(1)? as u64,
                            row.get::<_, i64>(2)? as u64,
                            row.get::<_, i64>(3)? as u64,
                            row.get::<_, i64>(4)? as u64,
                            row.get::<_, i64>(5)? as u64,
                        ))
                    })
                    .map_err(|err| err.to_string())?
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|err| err.to_string())?
            };

            for (date, left, right, middle, back, forward) in rows {
                writer
                    .write_record(["mouse", &date, "Left", &left.to_string()])
                    .map_err(|err| err.to_string())?;
                writer
                    .write_record(["mouse", &date, "Right", &right.to_string()])
                    .map_err(|err| err.to_string())?;
                writer
                    .write_record(["mouse", &date, "Middle", &middle.to_string()])
                    .map_err(|err| err.to_string())?;
                writer
                    .write_record(["mouse", &date, "Back", &back.to_string()])
                    .map_err(|err| err.to_string())?;
                writer
                    .write_record(["mouse", &date, "Forward", &forward.to_string()])
                    .map_err(|err| err.to_string())?;
            }
        }

        {
            let query = if cutoff.is_some() {
                "
                SELECT date, key_name, total_count
                FROM keyboard_daily_stats
                WHERE date >= ?1
                ORDER BY date ASC, total_count DESC, key_name ASC
                "
            } else {
                "
                SELECT date, key_name, total_count
                FROM keyboard_daily_stats
                ORDER BY date ASC, total_count DESC, key_name ASC
                "
            };

            let mut statement = connection.prepare(query).map_err(|err| err.to_string())?;
            let rows = if let Some(cutoff) = &cutoff {
                statement
                    .query_map(params![cutoff], |row| {
                        Ok((
                            row.get::<_, String>(0)?,
                            row.get::<_, String>(1)?,
                            row.get::<_, i64>(2)? as u64,
                        ))
                    })
                    .map_err(|err| err.to_string())?
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|err| err.to_string())?
            } else {
                statement
                    .query_map([], |row| {
                        Ok((
                            row.get::<_, String>(0)?,
                            row.get::<_, String>(1)?,
                            row.get::<_, i64>(2)? as u64,
                        ))
                    })
                    .map_err(|err| err.to_string())?
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|err| err.to_string())?
            };

            for (date, key, count) in rows {
                writer
                    .write_record(["keyboard", &date, &key, &count.to_string()])
                    .map_err(|err| err.to_string())?;
            }
        }

        writer.flush().map_err(|err| err.to_string())?;
        Ok(path)
    }
}

struct AppState {
    mouse_session: Mutex<MouseSessionStats>,
    keyboard_session: Mutex<HashMap<String, u64>>,
    recent_keyboard_events: Mutex<HashMap<String, Instant>>,
    visual_pressed_keys: Mutex<HashSet<String>>,
    paused: AtomicBool,
    webview_visible: AtomicBool,
    settings: Mutex<AppSettings>,
    settings_path: PathBuf,
    export_dir: PathBuf,
    database: Database,
}

static INPUT_CHANNEL: OnceLock<mpsc::Sender<InputEvent>> = OnceLock::new();

impl AppState {
    fn new(settings_path: PathBuf, export_dir: PathBuf, database: Database, settings: AppSettings) -> Self {
        Self {
            mouse_session: Mutex::new(MouseSessionStats::default()),
            keyboard_session: Mutex::new(HashMap::new()),
            recent_keyboard_events: Mutex::new(HashMap::new()),
            visual_pressed_keys: Mutex::new(HashSet::new()),
            paused: AtomicBool::new(false),
            webview_visible: AtomicBool::new(true),
            settings: Mutex::new(settings),
            settings_path,
            export_dir,
            database,
        }
    }

    fn session_snapshot(&self) -> AppResult<SessionSnapshot> {
        let mouse = self
            .mouse_session
            .lock()
            .map_err(|err| err.to_string())?
            .clone();

        let keys = self.keyboard_session.lock().map_err(|err| err.to_string())?;
        let mut counts = keys
            .iter()
            .map(|(key, count)| KeyCount {
                key: key.clone(),
                count: *count,
            })
            .collect::<Vec<_>>();
        counts.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.key.cmp(&b.key)));
        let total = counts.iter().map(|entry| entry.count).sum::<u64>();

        Ok(SessionSnapshot {
            mouse,
            keyboard: KeyboardSessionStats {
                total,
                unique_keys: counts.len() as u64,
                top_keys: counts.iter().take(8).cloned().collect(),
                keys: counts,
            },
        })
    }

    fn is_paused(&self) -> bool {
        self.paused.load(Ordering::Relaxed)
    }

    fn is_webview_visible(&self) -> bool {
        self.webview_visible.load(Ordering::Relaxed)
    }

    fn set_webview_visible(&self, visible: bool) {
        self.webview_visible.store(visible, Ordering::Relaxed);
    }

    fn set_visual_key_pressed(&self, key: &str, pressed: bool) -> AppResult<bool> {
        let mut keys = self
            .visual_pressed_keys
            .lock()
            .map_err(|err| err.to_string())?;

        Ok(if pressed {
            keys.insert(key.to_string())
        } else {
            keys.remove(key)
        })
    }

    fn set_paused(&self, paused: bool) {
        self.paused.store(paused, Ordering::Relaxed);
    }

    fn toggle_pause(&self) -> AppResult<bool> {
        let paused = !self.is_paused();
        self.set_paused(paused);
        Ok(paused)
    }

    fn reset_session(&self) -> AppResult<()> {
        *self.mouse_session.lock().map_err(|err| err.to_string())? = MouseSessionStats::default();
        self.keyboard_session
            .lock()
            .map_err(|err| err.to_string())?
            .clear();
        self.visual_pressed_keys
            .lock()
            .map_err(|err| err.to_string())?
            .clear();
        Ok(())
    }

    fn track_input(&self, event: InputEvent) -> AppResult<SessionSnapshot> {
        let now = Local::now();
        let date = now.format("%Y-%m-%d").to_string();
        let hour = now.hour();

        match event {
            InputEvent::KeyboardVisual { .. } => {}
            InputEvent::Mouse(button) => {
                let mut mouse = self.mouse_session.lock().map_err(|err| err.to_string())?;
                match button {
                    MouseButtonKind::Left => mouse.left += 1,
                    MouseButtonKind::Right => mouse.right += 1,
                    MouseButtonKind::Middle => mouse.middle += 1,
                    MouseButtonKind::Back => mouse.back += 1,
                    MouseButtonKind::Forward => mouse.forward += 1,
                }
                mouse.total += 1;
                drop(mouse);
                self.database.record_mouse_click(button, &date, hour)?;
            }
            InputEvent::Keyboard { key, combo } => {
                let key_signature = format!("key:{key}");
                let combo_signature = combo.as_ref().map(|value| format!("combo:{value}"));

                let record_key = self.should_record_keyboard_event(&key_signature)?;
                let record_combo = if let (Some(combo), Some(signature)) = (combo.as_ref(), combo_signature.as_ref()) {
                    let _ = combo;
                    self.should_record_keyboard_event(signature)?
                } else {
                    false
                };

                if record_key {
                    let mut keys = self.keyboard_session.lock().map_err(|err| err.to_string())?;
                    *keys.entry(key.clone()).or_insert(0) += 1;
                }

                if record_key || record_combo {
                    self.database
                        .record_key_press(
                            &key,
                            if record_combo { combo.as_deref() } else { None },
                            &date,
                            hour,
                        )?;
                }
            }
        }

        self.session_snapshot()
    }

    fn should_record_keyboard_event(&self, signature: &str) -> AppResult<bool> {
        let mut recent = self
            .recent_keyboard_events
            .lock()
            .map_err(|err| err.to_string())?;
        let now = Instant::now();
        recent.retain(|_, timestamp| now.duration_since(*timestamp) < StdDuration::from_millis(250));

        if let Some(timestamp) = recent.get(signature) {
            if now.duration_since(*timestamp) < StdDuration::from_millis(40) {
                return Ok(false);
            }
        }

        recent.insert(signature.to_string(), now);
        Ok(true)
    }

    fn settings(&self) -> AppResult<AppSettings> {
        self.settings
            .lock()
            .map(|settings| settings.clone())
            .map_err(|err| err.to_string())
    }

    fn update_settings(&self, settings: AppSettings) -> AppResult<()> {
        if let Some(parent) = self.settings_path.parent() {
            fs::create_dir_all(parent).map_err(|err| err.to_string())?;
        }
        let payload = serde_json::to_vec_pretty(&settings).map_err(|err| err.to_string())?;
        fs::write(&self.settings_path, payload).map_err(|err| err.to_string())?;
        *self.settings.lock().map_err(|err| err.to_string())? = settings;
        Ok(())
    }
}

#[tauri::command]
fn get_session_snapshot(state: State<'_, Arc<AppState>>) -> AppResult<SessionSnapshot> {
    state.session_snapshot()
}

#[tauri::command]
fn is_paused(state: State<'_, Arc<AppState>>) -> bool {
    state.is_paused()
}

#[tauri::command]
fn toggle_pause(app: AppHandle, state: State<'_, Arc<AppState>>) -> AppResult<bool> {
    let paused = state.toggle_pause()?;
    emit_pause_state(&app, paused)?;
    Ok(paused)
}

#[tauri::command]
fn reset_session(app: AppHandle, state: State<'_, Arc<AppState>>) -> AppResult<()> {
    state.reset_session()?;
    app.emit(EVENT_SESSION_RESET, ()).map_err(|err| err.to_string())?;
    Ok(())
}

#[tauri::command]
fn export_csv(state: State<'_, Arc<AppState>>, days: Option<u32>) -> AppResult<String> {
    let path = state.database.export_csv(&state.export_dir, days)?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn get_mouse_history(
    state: State<'_, Arc<AppState>>,
    days: Option<u32>,
    start_date: Option<String>,
    end_date: Option<String>,
) -> AppResult<Vec<MouseDailyAggregate>> {
    state.database.get_mouse_history(days, start_date, end_date)
}

#[tauri::command]
fn get_keyboard_history(
    state: State<'_, Arc<AppState>>,
    days: Option<u32>,
    start_date: Option<String>,
    end_date: Option<String>,
) -> AppResult<Vec<KeyboardDailyAggregate>> {
    state.database.get_keyboard_history(days, start_date, end_date)
}

#[tauri::command]
fn get_mouse_lifetime_stats(state: State<'_, Arc<AppState>>) -> AppResult<MouseLifetimeStats> {
    state.database.get_mouse_lifetime_stats()
}

#[tauri::command]
fn get_keyboard_lifetime_stats(state: State<'_, Arc<AppState>>) -> AppResult<KeyboardLifetimeStats> {
    state.database.get_keyboard_lifetime_stats()
}

#[tauri::command]
fn get_keyboard_heatmap(
    state: State<'_, Arc<AppState>>,
    days: Option<u32>,
    start_date: Option<String>,
    end_date: Option<String>,
) -> AppResult<Vec<KeyCount>> {
    state.database.get_keyboard_heatmap(days, start_date, end_date)
}

#[tauri::command]
fn record_frontend_key(
    state: State<'_, Arc<AppState>>,
    key: String,
    ctrl: bool,
    alt: bool,
    shift: bool,
    meta: bool,
) -> AppResult<SessionSnapshot> {
    if let Some(key) = normalize_frontend_key(&key) {
        let combo = build_combo_name(&key, ctrl, alt, shift, meta);
        return state.track_input(InputEvent::Keyboard { key, combo });
    }
    state.session_snapshot()
}

#[tauri::command]
fn get_settings(state: State<'_, Arc<AppState>>) -> AppResult<AppSettings> {
    state.settings()
}

#[tauri::command]
fn save_settings(app: AppHandle, state: State<'_, Arc<AppState>>, settings: AppSettings) -> AppResult<()> {
    state.update_settings(settings.clone())?;
    apply_runtime_settings(&app, &state, &settings)?;
    app.emit(EVENT_SETTINGS_UPDATED, settings)
        .map_err(|err| err.to_string())?;
    Ok(())
}

#[tauri::command]
fn apply_data_retention(state: State<'_, Arc<AppState>>, days: u32) -> AppResult<()> {
    state.database.apply_retention(days)
}

fn cutoff_string(days: u32) -> String {
    (Local::now().date_naive() - Duration::days(i64::from(days.saturating_sub(1))))
        .format("%Y-%m-%d")
        .to_string()
}

fn build_date_filter(
    days: Option<u32>,
    start_date: Option<&str>,
    end_date: Option<&str>,
    column: &str,
) -> DateFilter {
    let mut clauses = Vec::new();
    let mut params = Vec::new();

    if let Some(start_date) = start_date.filter(|value| !value.is_empty()) {
        clauses.push(format!("{column} >= ?{}", params.len() + 1));
        params.push(start_date.to_string());
    }

    if let Some(end_date) = end_date.filter(|value| !value.is_empty()) {
        clauses.push(format!("{column} <= ?{}", params.len() + 1));
        params.push(end_date.to_string());
    }

    if clauses.is_empty() {
        if let Some(days) = days {
            clauses.push(format!("{column} >= ?1"));
            params.push(cutoff_string(days));
        }
    }

    DateFilter {
        clause: if clauses.is_empty() {
            String::new()
        } else {
            format!("WHERE {}", clauses.join(" AND "))
        },
        params,
    }
}

fn ensure_column(connection: &Connection, table: &str, column: &str, definition: &str) -> AppResult<()> {
    let query = format!("SELECT 1 FROM pragma_table_info('{table}') WHERE name = ?1 LIMIT 1");
    let exists = connection
        .query_row(
            &query,
            params![column],
            |_row| Ok(()),
        )
        .optional()
        .map_err(|err| err.to_string())?
        .is_some();

    if !exists {
        connection
            .execute(
                &format!("ALTER TABLE {table} ADD COLUMN {column} {definition}"),
                [],
            )
            .map_err(|err| err.to_string())?;
    }

    Ok(())
}

fn average(total: u64, divisor: u64) -> f64 {
    if divisor == 0 {
        0.0
    } else {
        total as f64 / divisor as f64
    }
}

fn percentage(value: u64, total: u64) -> f64 {
    if total == 0 {
        0.0
    } else {
        (value as f64 / total as f64) * 100.0
    }
}

fn peak_hour(distribution: &[u64]) -> u32 {
    distribution
        .iter()
        .enumerate()
        .max_by_key(|(_, total)| *total)
        .map(|(hour, _)| hour as u32)
        .unwrap_or(0)
}

fn is_modifier_key(key: &str) -> bool {
    matches!(key, "Ctrl" | "Alt" | "Shift" | "Win")
}

fn build_combo_name(key: &str, ctrl: bool, alt: bool, shift: bool, meta: bool) -> Option<String> {
    if is_modifier_key(key) {
        return None;
    }

    let mut parts = Vec::new();
    if ctrl {
        parts.push("Ctrl");
    }
    if alt {
        parts.push("Alt");
    }
    if shift {
        parts.push("Shift");
    }
    if meta {
        parts.push("Win");
    }

    if parts.is_empty() {
        None
    } else {
        parts.push(key);
        Some(parts.join("+"))
    }
}

fn normalize_frontend_key(key: &str) -> Option<String> {
    let key = key.trim();
    if key.is_empty() {
        return None;
    }

    let normalized = match key {
        "Escape" | "Esc" => "Esc",
        " " | "Space" | "Spacebar" => "Space",
        "Backspace" => "Backspace",
        "Tab" => "Tab",
        "Enter" => "Enter",
        "Shift" => "Shift",
        "Control" | "Ctrl" => "Ctrl",
        "Alt" | "AltGraph" => "Alt",
        "Meta" | "OS" | "Win" => "Win",
        "ContextMenu" | "Menu" => "Menu",
        "CapsLock" | "Caps" => "Caps",
        "PageUp" | "PgUp" => "PgUp",
        "PageDown" | "PgDn" => "PgDn",
        "Delete" | "Del" => "Del",
        "Insert" | "Ins" => "Ins",
        "ArrowUp" | "Up" => "Up",
        "ArrowDown" | "Down" => "Down",
        "ArrowLeft" | "Left" => "Left",
        "ArrowRight" | "Right" => "Right",
        _ => {
            if key.len() == 1 {
                return Some(key.to_uppercase());
            }
            return Some(key.to_string());
        }
    };

    Some(normalized.to_string())
}

fn emit_pause_state(app: &AppHandle, paused: bool) -> AppResult<()> {
    app.emit(EVENT_TRACKING_PAUSED, paused)
        .map_err(|err| err.to_string())
}

fn show_main_window(app: &AppHandle) -> AppResult<()> {
    if let Some(window) = app.get_webview_window("main") {
        window.show().map_err(|err| err.to_string())?;
        window.unminimize().map_err(|err| err.to_string())?;
        window.set_focus().map_err(|err| err.to_string())?;
    }
    if let Some(state) = app.try_state::<Arc<AppState>>() {
        state.set_webview_visible(true);
        let _ = app.emit(EVENT_WINDOW_VISIBILITY, true);
        if let Ok(snapshot) = state.session_snapshot() {
            let _ = app.emit(EVENT_SESSION_UPDATE, snapshot);
        }
    }
    Ok(())
}

fn hide_main_window(app: &AppHandle) -> AppResult<()> {
    if let Some(window) = app.get_webview_window("main") {
        window.hide().map_err(|err| err.to_string())?;
    }
    if let Some(state) = app.try_state::<Arc<AppState>>() {
        state.set_webview_visible(false);
        let _ = app.emit(EVENT_WINDOW_VISIBILITY, false);
    }
    Ok(())
}

fn toggle_main_window(app: &AppHandle) -> AppResult<()> {
    if let Some(window) = app.get_webview_window("main") {
        if window.is_visible().map_err(|err| err.to_string())? {
            hide_main_window(app)?;
        } else {
            show_main_window(app)?;
        }
    }
    Ok(())
}

fn apply_autostart(app: &AppHandle, settings: &AppSettings) -> AppResult<()> {
    #[cfg(debug_assertions)]
    {
        let _ = (app, settings);
        Ok(())
    }

    #[cfg(not(debug_assertions))]
    {
        use tauri_plugin_autostart::ManagerExt as _;

        let autostart = app.autolaunch();
        let enabled = autostart.is_enabled().unwrap_or(false);

        if settings.autostart && !enabled {
            autostart.enable().map_err(|err| err.to_string())?;
        } else if !settings.autostart && enabled {
            autostart.disable().map_err(|err| err.to_string())?;
        }

        Ok(())
    }
}

fn register_hotkey(app: &AppHandle, settings: &AppSettings) -> AppResult<()> {
    let global_shortcut = app.global_shortcut();
    let _ = global_shortcut.unregister_all();
    if let Err(err) = global_shortcut
        .on_shortcut(settings.pause_hotkey.as_str(), move |app, _shortcut, event: ShortcutEvent| {
            if event.state == ShortcutState::Pressed {
                if let Some(state) = app.try_state::<Arc<AppState>>() {
                    if let Ok(paused) = state.toggle_pause() {
                        let _ = emit_pause_state(app, paused);
                    }
                }
            }
        })
    {
        eprintln!("failed to register global hotkey {}: {err}", settings.pause_hotkey);
    }

    Ok(())
}

fn apply_runtime_settings(app: &AppHandle, state: &Arc<AppState>, settings: &AppSettings) -> AppResult<()> {
    apply_autostart(app, settings)?;
    register_hotkey(app, settings)?;
    state.database.apply_retention(settings.data_retention_days)?;
    Ok(())
}

fn emit_session_update_if_visible(app: &AppHandle, state: &Arc<AppState>, snapshot: SessionSnapshot) {
    if state.is_webview_visible() {
        let _ = app.emit(EVENT_SESSION_UPDATE, snapshot);
    }
}

fn emit_key_visual_if_visible(app: &AppHandle, state: &Arc<AppState>, key: String, pressed: bool) {
    if state.is_webview_visible() {
        let _ = app.emit(EVENT_KEY_VISUAL, KeyVisualEvent { key, pressed });
    }
}

fn handle_tray_menu(app: &AppHandle, id: &str) {
    match id {
        MENU_TOGGLE_WINDOW => {
            let _ = toggle_main_window(app);
        }
        MENU_TOGGLE_TRACKING => {
            if let Some(state) = app.try_state::<Arc<AppState>>() {
                if let Ok(paused) = state.toggle_pause() {
                    let _ = emit_pause_state(app, paused);
                }
            }
        }
        MENU_RESET_SESSION => {
            if let Some(state) = app.try_state::<Arc<AppState>>() {
                if state.reset_session().is_ok() {
                    let _ = app.emit(EVENT_SESSION_RESET, ());
                }
            }
        }
        MENU_QUIT => app.exit(0),
        _ => {}
    }
}

fn create_tray(app: &AppHandle) -> AppResult<()> {
    let menu = MenuBuilder::new(app)
        .text(MENU_TOGGLE_WINDOW, "Show / Hide ClickPulse")
        .text(MENU_TOGGLE_TRACKING, "Pause / Resume Tracking")
        .text(MENU_RESET_SESSION, "Reset Session")
        .separator()
        .text(MENU_QUIT, "Quit")
        .build()
        .map_err(|err| err.to_string())?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .tooltip(APP_TITLE)
        .on_menu_event(|app, event| handle_tray_menu(app, event.id().as_ref()))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let _ = toggle_main_window(&tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app).map_err(|err| err.to_string())?;
    Ok(())
}

fn spawn_input_trackers(app: AppHandle) {
    let (sender, receiver) = mpsc::channel::<InputEvent>();
    let _ = INPUT_CHANNEL.set(sender);

    thread::spawn(move || {
        if let Err(err) = run_mouse_listener() {
            eprintln!("mouse listener stopped: {err}");
        }
    });

    thread::spawn(move || {
        if let Err(err) = run_keyboard_listener() {
            eprintln!("keyboard listener stopped: {err}");
        }
    });

    thread::spawn(move || {
        while let Ok(event) = receiver.recv() {
            let Some(state) = app.try_state::<Arc<AppState>>() else {
                continue;
            };

            if let InputEvent::KeyboardVisual { key, pressed } = event {
                if state.set_visual_key_pressed(&key, pressed).unwrap_or(true) {
                    emit_key_visual_if_visible(&app, &state, key, pressed);
                }
                continue;
            }

            if state.is_paused() {
                continue;
            }

            match state.track_input(event) {
                Ok(snapshot) => {
                    emit_session_update_if_visible(&app, &state, snapshot);
                }
                Err(err) => eprintln!("failed to record input: {err}"),
            }
        }
    });
}

#[cfg(target_os = "windows")]
fn run_mouse_listener() -> AppResult<()> {
    unsafe extern "system" fn mouse_proc(code: i32, w_param: WPARAM, l_param: LPARAM) -> LRESULT {
        if code == HC_ACTION as i32 {
            if let Some(sender) = INPUT_CHANNEL.get() {
                let button = match w_param.0 as u32 {
                    WM_LBUTTONDOWN => Some(MouseButtonKind::Left),
                    WM_RBUTTONDOWN => Some(MouseButtonKind::Right),
                    WM_MBUTTONDOWN => Some(MouseButtonKind::Middle),
                    WM_XBUTTONDOWN if l_param.0 != 0 => {
                        let mouse_struct = *(l_param.0 as *const MSLLHOOKSTRUCT);
                        let x_button = ((mouse_struct.mouseData >> 16) & 0xffff) as u16;
                        match x_button {
                            1 => Some(MouseButtonKind::Back),
                            2 => Some(MouseButtonKind::Forward),
                            _ => None,
                        }
                    }
                    _ => None,
                };

                if let Some(button) = button {
                    let _ = sender.send(InputEvent::Mouse(button));
                }
            }
        }

        CallNextHookEx(Some(HHOOK::default()), code, w_param, l_param)
    }

    unsafe {
        let instance = GetModuleHandleW(None).unwrap_or_default();
        let hook = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_proc), Some(instance.into()), 0)
            .map_err(|err| err.to_string())?;

        let mut message = MSG::default();
        while GetMessageW(&mut message, None, 0, 0).into() {
            let _ = TranslateMessage(&message);
            DispatchMessageW(&message);
        }

        let _ = UnhookWindowsHookEx(hook);
    }

    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn run_mouse_listener() -> AppResult<()> {
    Err("global mouse tracking is only implemented for Windows in this build".to_string())
}

#[cfg(target_os = "windows")]
fn run_keyboard_listener() -> AppResult<()> {
    unsafe extern "system" fn keyboard_proc(code: i32, w_param: WPARAM, l_param: LPARAM) -> LRESULT {
        if code == HC_ACTION as i32 {
            let message = w_param.0 as u32;
            if (message == WM_KEYDOWN
                || message == WM_SYSKEYDOWN
                || message == WM_KEYUP
                || message == WM_SYSKEYUP)
                && l_param.0 != 0
            {
                let key_struct = *(l_param.0 as *const KBDLLHOOKSTRUCT);
                if let Some(key) = normalize_key_code(key_struct.vkCode) {
                    if let Some(sender) = INPUT_CHANNEL.get() {
                        if message == WM_KEYDOWN || message == WM_SYSKEYDOWN {
                            let _ = sender.send(InputEvent::KeyboardVisual {
                                key,
                                pressed: true,
                            });
                            return CallNextHookEx(Some(HHOOK::default()), code, w_param, l_param);
                        }

                        let _ = sender.send(InputEvent::KeyboardVisual {
                            key: key.clone(),
                            pressed: false,
                        });
                        let ctrl = key_down(VK_CONTROL.0 as i32)
                            || key_down(VK_LCONTROL.0 as i32)
                            || key_down(VK_RCONTROL.0 as i32);
                        let alt = key_down(VK_MENU.0 as i32)
                            || key_down(VK_LMENU.0 as i32)
                            || key_down(VK_RMENU.0 as i32);
                        let shift = key_down(VK_SHIFT.0 as i32)
                            || key_down(VK_LSHIFT.0 as i32)
                            || key_down(VK_RSHIFT.0 as i32);
                        let meta = key_down(VK_LWIN.0 as i32) || key_down(VK_RWIN.0 as i32);
                        let combo = build_combo_name(&key, ctrl, alt, shift, meta);
                        let _ = sender.send(InputEvent::Keyboard { key, combo });
                    }
                }
            }
        }

        CallNextHookEx(Some(HHOOK::default()), code, w_param, l_param)
    }

    unsafe {
        let instance = GetModuleHandleW(None).unwrap_or_default();
        let hook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_proc), Some(instance.into()), 0)
            .map_err(|err| err.to_string())?;

        let mut message = MSG::default();
        while GetMessageW(&mut message, None, 0, 0).into() {
            let _ = TranslateMessage(&message);
            DispatchMessageW(&message);
        }

        let _ = UnhookWindowsHookEx(hook);
    }

    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn run_keyboard_listener() -> AppResult<()> {
    Err("global keyboard tracking is only implemented for Windows in this build".to_string())
}

fn normalize_key_code(code: u32) -> Option<String> {
    let key = match code {
        0x08 => "Backspace",
        0x09 => "Tab",
        0x0D => "Enter",
        0x10 => "Shift",
        0x11 => "Ctrl",
        0x12 => "Alt",
        0x14 => "Caps",
        0x1B => "Esc",
        0x20 => "Space",
        0x21 => "PgUp",
        0x22 => "PgDn",
        0x23 => "End",
        0x24 => "Home",
        0x25 => "Left",
        0x26 => "Up",
        0x27 => "Right",
        0x28 => "Down",
        0x2D => "Ins",
        0x2E => "Del",
        0x5B | 0x5C => "Win",
        0x5D => "Menu",
        0x60 => "Num0",
        0x61 => "Num1",
        0x62 => "Num2",
        0x63 => "Num3",
        0x64 => "Num4",
        0x65 => "Num5",
        0x66 => "Num6",
        0x67 => "Num7",
        0x68 => "Num8",
        0x69 => "Num9",
        0x6A => "Num*",
        0x6B => "Num+",
        0x6D => "Num-",
        0x6E => "Num.",
        0x6F => "Num/",
        0x70 => "F1",
        0x71 => "F2",
        0x72 => "F3",
        0x73 => "F4",
        0x74 => "F5",
        0x75 => "F6",
        0x76 => "F7",
        0x77 => "F8",
        0x78 => "F9",
        0x79 => "F10",
        0x7A => "F11",
        0x7B => "F12",
        0xBA => ";",
        0xBB => "=",
        0xBC => ",",
        0xBD => "-",
        0xBE => ".",
        0xBF => "/",
        0xC0 => "`",
        0xDB => "[",
        0xDC => "\\",
        0xDD => "]",
        0xDE => "'",
        code if (0x30..=0x39).contains(&code) => {
            return char::from_u32(code).map(|value| value.to_string());
        }
        code if (0x41..=0x5A).contains(&code) => {
            return char::from_u32(code).map(|value| value.to_string());
        }
        _ => return None,
    };

    Some(key.to_string())
}

#[cfg(target_os = "windows")]
fn key_down(code: i32) -> bool {
    unsafe { (GetAsyncKeyState(code) as u16 & 0x8000) != 0 }
}

fn load_settings(path: &Path) -> AppSettings {
    fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<AppSettings>(&bytes).ok())
        .unwrap_or_default()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if let Some(state) = window.app_handle().try_state::<Arc<AppState>>() {
                    if state
                        .settings()
                        .map(|settings| settings.minimize_to_tray)
                        .unwrap_or(false)
                    {
                        api.prevent_close();
                        state.set_webview_visible(false);
                        let _ = window.hide();
                    }
                }
            }
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::Builder::new().arg("--autostart").build())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|err| tauri::Error::Io(std::io::Error::other(err)))?;
            fs::create_dir_all(&app_data_dir).map_err(tauri::Error::Io)?;

            let settings_path = app_data_dir.join("settings.json");
            let export_dir = app_data_dir.join("exports");
            let database = Database::new(&app_data_dir.join("clickpulse.db"))
                .map_err(|err| tauri::Error::Io(std::io::Error::other(err)))?;
            let settings = load_settings(&settings_path);
            let state = Arc::new(AppState::new(settings_path, export_dir, database, settings.clone()));

            app.manage(state.clone());
            create_tray(&app.handle()).map_err(|err| tauri::Error::Io(std::io::Error::other(err)))?;
            apply_runtime_settings(&app.handle(), &state, &settings)
                .map_err(|err| tauri::Error::Io(std::io::Error::other(err)))?;
            spawn_input_trackers(app.handle().clone());

            if env::args().any(|arg| arg == "--autostart") {
                let _ = hide_main_window(&app.handle());
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_session_snapshot,
            is_paused,
            toggle_pause,
            reset_session,
            export_csv,
            get_mouse_history,
            get_keyboard_history,
            get_mouse_lifetime_stats,
            get_keyboard_lifetime_stats,
            get_keyboard_heatmap,
            record_frontend_key,
            get_settings,
            save_settings,
            apply_data_retention
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
