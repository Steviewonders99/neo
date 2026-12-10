use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::pty::PaneKind;

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Workspace {
    pub panes: Vec<SavedPane>,
    pub focused_id: Option<Uuid>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedPane {
    pub id: Uuid,
    pub cwd: String,
    pub task: String,
    pub kind: PaneKind,
    pub minimized: bool,
    pub codex_thread: Option<String>,
    pub claude_session: Option<Uuid>,
}

pub fn load(directory: &Path) -> io::Result<Workspace> {
    match File::open(directory.join("workspace.json")) {
        Ok(file) => serde_json::from_reader(file).map_err(io::Error::other),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Workspace::default()),
        Err(error) => Err(error),
    }
}

pub fn save(directory: &Path, workspace: &Workspace) -> io::Result<()> {
    fs::create_dir_all(directory)?;
    let temporary_path = directory.join(format!("workspace-{}.tmp", Uuid::new_v4()));
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut temporary = options.open(&temporary_path)?;
    let result = (|| {
        serde_json::to_writer(&mut temporary, workspace)?;
        temporary.write_all(b"\n")?;
        temporary.sync_all()?;
        fs::rename(&temporary_path, directory.join("workspace.json"))?;
        #[cfg(unix)]
        File::open(directory)?.sync_all()?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(temporary_path);
    }
    result
}

fn cli_home(variable: &str, fallback: &str) -> Option<PathBuf> {
    std::env::var_os(variable)
        .filter(|path| !path.is_empty())
        .map(PathBuf::from)
        .or_else(|| dirs::home_dir().map(|home| home.join(fallback)))
}

pub fn has_claude_transcript(id: Uuid) -> bool {
    let Some(home) = cli_home("CLAUDE_CONFIG_DIR", ".claude") else {
        return false;
    };
    let filename = format!("{id}.jsonl");
    let Ok(projects) = fs::read_dir(home.join("projects")) else {
        return false;
    };
    projects.flatten().any(|project| {
        project
            .path()
            .join(&filename)
            .metadata()
            .is_ok_and(|file| file.is_file() && file.len() != 0)
    })
}

pub fn claude_session_for_process(pid: u32) -> Option<Uuid> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Session {
        session_id: Uuid,
    }

    let home = cli_home("CLAUDE_CONFIG_DIR", ".claude")?;
    let file = File::open(home.join("sessions").join(format!("{pid}.json"))).ok()?;
    let session: Session = serde_json::from_reader(file).ok()?;
    Some(session.session_id)
}

pub fn find_codex_thread(key: &str) -> Option<Uuid> {
    if !(29..=36).contains(&key.len()) || Uuid::parse_str(&format!("{key:0<36}")).is_err() {
        return None;
    }
    let home = cli_home("CODEX_HOME", ".codex")?;
    let mut matches = Vec::new();
    // Active rollouts live under sessions/YYYY/MM/DD. Archived rollouts are flat.
    collect_rollouts(&home.join("sessions"), 3, key, &mut matches);
    collect_rollouts(&home.join("archived_sessions"), 0, key, &mut matches);
    matches.sort_unstable();
    matches.dedup();
    match matches.as_slice() {
        [id] => Some(*id),
        _ => None,
    }
}

fn collect_rollouts(directory: &Path, depth: usize, key: &str, matches: &mut Vec<Uuid>) {
    let Ok(entries) = fs::read_dir(directory) else {
        return;
    };
    for entry in entries.flatten() {
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if depth > 0 && kind.is_dir() {
            collect_rollouts(&entry.path(), depth - 1, key, matches);
        } else if kind.is_file() {
            let name = entry.file_name();
            let id = name.to_str().and_then(|name| {
                let stem = name.strip_prefix("rollout-")?.strip_suffix(".jsonl")?;
                stem.get(stem.len().checked_sub(36)?..)
            });
            if let Some(id) = id.filter(|id| id.starts_with(key)) {
                if let Ok(id) = Uuid::parse_str(id) {
                    matches.push(id);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_and_replaces_workspace() {
        let directory = std::env::temp_dir().join(Uuid::new_v4().to_string());
        assert!(load(&directory).unwrap().panes.is_empty());

        let pane = SavedPane {
            id: Uuid::new_v4(),
            cwd: "/project with spaces".into(),
            task: "Recovery test".into(),
            kind: PaneKind::Codex,
            minimized: true,
            codex_thread: Some(Uuid::new_v4().to_string()),
            claude_session: None,
        };
        let workspace = Workspace {
            panes: vec![pane],
            focused_id: None,
        };
        save(&directory, &workspace).unwrap();
        let loaded = load(&directory).unwrap();
        assert_eq!(loaded.panes[0].id, workspace.panes[0].id);
        assert_eq!(
            loaded.panes[0].codex_thread,
            workspace.panes[0].codex_thread
        );
        assert!(loaded.panes[0].minimized);

        save(&directory, &Workspace::default()).unwrap();
        assert!(load(&directory).unwrap().panes.is_empty());
        assert_eq!(fs::read_dir(&directory).unwrap().count(), 1);
        fs::remove_dir_all(directory).unwrap();
    }
}
