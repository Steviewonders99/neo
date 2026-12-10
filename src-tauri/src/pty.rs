use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use parking_lot::Mutex;
use portable_pty::{native_pty_system, CommandBuilder, PtySize};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Runtime};
use tokio::sync::mpsc;
use uuid::Uuid;

use crate::activity::ActivityDetector;
use crate::workspace;

pub type PaneId = String;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpawnRequest {
    pub id: PaneId,
    pub cwd: String,
    pub kind: PaneKind,
    pub cols: u16,
    pub rows: u16,
    pub restore: bool,
    pub codex_thread: Option<String>,
    pub claude_session: Option<Uuid>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum PaneKind {
    Claude,
    Codex,
    Shell,
}

pub struct PaneHandle {
    pub master_writer: Box<dyn Write + Send>,
    pub child_killer: Box<dyn portable_pty::ChildKiller + Send + Sync>,
    pub resize_handle: Box<dyn portable_pty::MasterPty + Send>,
    pub input_tx: mpsc::UnboundedSender<Vec<u8>>,
    pub detector: Arc<Mutex<ActivityDetector>>,
    pub alive: Arc<AtomicBool>,
    pub kind: PaneKind,
    pub summary_emitted: Arc<AtomicBool>,
}

#[derive(Default)]
pub struct PtyManager {
    pub(crate) panes: Mutex<HashMap<PaneId, PaneHandle>>,
}

impl PtyManager {
    pub fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }

    pub fn has(&self, id: &str) -> bool {
        self.panes.lock().contains_key(id)
    }

    pub fn remove(&self, id: &str) -> Option<PaneHandle> {
        self.panes.lock().remove(id)
    }

    pub fn insert(&self, id: PaneId, handle: PaneHandle) {
        self.panes.lock().insert(id, handle);
    }
}

fn build_command(kind: PaneKind, cwd: &str, claude_id: Uuid, resume: Option<Uuid>) -> CommandBuilder {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
    let mut cmd = CommandBuilder::new(&shell);
    cmd.arg("-l");
    let cli = match kind {
        PaneKind::Claude => Some(match resume {
            Some(thread) => format!("exec claude --resume {thread}"),
            None => format!("exec claude --session-id {claude_id}"),
        }),
        PaneKind::Codex => {
            // NEO reads Codex's title updates to associate the active thread with
            // this pane, including several Codex sessions in the same directory.
            let command = "exec codex -c 'tui.terminal_title=[\"thread-id\", \"thread-title\"]'";
            Some(match resume {
                Some(thread) => format!("{command} resume {thread}"),
                None => command.to_owned(),
            })
        }
        PaneKind::Shell => None,
    };
    if let Some(cli) = cli {
        cmd.arg("-c");
        cmd.arg(cli);
    }
    cmd.cwd(cwd);
    // CommandBuilder inherits the environment, but the PTY is backed by xterm.js
    // even when NEO launches from Finder with no TERM set.
    cmd.env("TERM", "xterm-256color");
    cmd.env_remove("COLORTERM");
    // NEO renders every pane monochrome white, so ask tools to skip colour.
    //   NO_COLOR     the cross-language convention (chalk, ink, ripgrep, ...)
    //   FORCE_COLOR  Node's explicit off switch, overrides chalk's own probing
    //   CLICOLOR     BSD coreutils on macOS (ls and friends)
    cmd.env("NO_COLOR", "1");
    cmd.env("FORCE_COLOR", "0");
    cmd.env("CLICOLOR", "0");
    cmd
}

pub async fn spawn_pane<R: Runtime>(
    app: AppHandle<R>,
    manager: Arc<PtyManager>,
    req: SpawnRequest,
) -> Result<(), String> {
    // portable-pty otherwise falls back to the home directory for a bad cwd.
    if !std::path::Path::new(&req.cwd).is_dir() {
        return Err(format!("Directory does not exist: {}", req.cwd));
    }
    let pane_id = Uuid::parse_str(&req.id).map_err(|_| "Invalid pane ID".to_string())?;
    let claude_id = req.claude_session.unwrap_or(pane_id);
    let resume = match req.kind {
        PaneKind::Claude if req.restore && workspace::has_claude_transcript(claude_id) => {
            Some(claude_id)
        }
        PaneKind::Codex if req.restore => req
            .codex_thread
            .as_deref()
            .and_then(workspace::find_codex_thread),
        _ => None,
    };
    let pair = native_pty_system()
        .openpty(PtySize {
            rows: req.rows,
            cols: req.cols,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| format!("Could not open a terminal: {e}"))?;

    let mut master_reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let master_writer = pair.master.take_writer().map_err(|e| e.to_string())?;
    let mut child = pair
        .slave
        .spawn_command(build_command(req.kind, &req.cwd, claude_id, resume))
        .map_err(|e| format!("spawn failed: {e}"))?;
    drop(pair.slave);

    let child_killer = child.clone_killer();

    let (input_tx, mut input_rx) = mpsc::unbounded_channel::<Vec<u8>>();
    let detector = Arc::new(Mutex::new(ActivityDetector::new()));
    let alive = Arc::new(AtomicBool::new(true));
    let summary_emitted = Arc::new(AtomicBool::new(false));
    let kind = req.kind;

    if let (PaneKind::Claude, Some(pid)) = (kind, child.process_id()) {
        let app = app.clone();
        let id = req.id.clone();
        let alive = alive.clone();
        tauri::async_runtime::spawn(async move {
            // Claude updates this record when /resume or /clear changes the
            // conversation within an existing terminal process.
            let mut last_session = claude_id;
            let mut interval = tokio::time::interval(std::time::Duration::from_secs(1));
            loop {
                interval.tick().await;
                if !alive.load(Ordering::SeqCst) {
                    break;
                }
                if let Some(session) = workspace::claude_session_for_process(pid) {
                    if session != last_session {
                        last_session = session;
                        let _ = app.emit(&format!("pty:claude-session:{id}"), session);
                    }
                }
            }
        });
    }

    manager.insert(
        req.id.clone(),
        PaneHandle {
            master_writer,
            child_killer,
            resize_handle: pair.master,
            input_tx,
            detector: detector.clone(),
            alive: alive.clone(),
            kind,
            summary_emitted: summary_emitted.clone(),
        },
    );

    if req.restore && req.codex_thread.is_some() && resume.is_none() {
        let message = "NEO could not find this Codex conversation locally. Starting a new session.\r\n";
        let _ = app.emit(&format!("pty:data:{}", req.id), message.as_bytes());
    }

    // Reader thread
    let id_r = req.id.clone();
    let app_r = app.clone();
    let alive_r = alive.clone();
    std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        loop {
            match master_reader.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    let chunk = buf[..n].to_vec();
                    let _ = app_r.emit(&format!("pty:data:{id_r}"), chunk);
                }
                Err(_) => break,
            }
        }
        let code = child.wait().ok().map(|s| s.exit_code() as i32);
        alive_r.store(false, Ordering::SeqCst);
        let _ = app_r.emit(&format!("pty:exit:{id_r}"), code);
    });

    // Writer thread
    let id_w = req.id.clone();
    let manager_w = manager.clone();
    std::thread::spawn(move || {
        while let Some(bytes) = input_rx.blocking_recv() {
            let mut guard = manager_w.panes.lock();
            if let Some(handle) = guard.get_mut(&id_w) {
                let _ = handle.master_writer.write_all(&bytes);
                let _ = handle.master_writer.flush();
            } else {
                break;
            }
        }
    });

    Ok(())
}

pub fn resize_pane(manager: &PtyManager, id: &str, cols: u16, rows: u16) -> Result<(), String> {
    let mut guard = manager.panes.lock();
    let handle = guard.get_mut(id).ok_or_else(|| "no such pane".to_string())?;
    handle
        .resize_handle
        .resize(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| format!("resize failed: {e}"))
}

pub fn write_to_pane(manager: &PtyManager, id: &str, data: Vec<u8>) -> Result<(), String> {
    let guard = manager.panes.lock();
    let handle = guard.get(id).ok_or_else(|| "no such pane".to_string())?;
    handle
        .input_tx
        .send(data)
        .map_err(|_| "input channel closed".to_string())
}

pub fn kill_pane(manager: &PtyManager, id: &str) -> Result<(), String> {
    let mut handle = manager.remove(id).ok_or_else(|| "no such pane".to_string())?;
    handle.alive.store(false, Ordering::SeqCst);
    handle.child_killer.kill().map_err(|e| format!("kill failed: {e}"))
}
