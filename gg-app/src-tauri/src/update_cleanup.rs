//! Old updater downloads in the temp folder. On Windows the updater plugin
//! keeps every downloaded installer in `%TEMP%\<product>-<version>-updater-*`
//! and never deletes it, so each update leaves another one behind.

use std::fs;
use std::path::Path;
use std::time::{Duration, SystemTime};

/// Younger folders may belong to an install running right now.
const MIN_AGE: Duration = Duration::from_secs(10 * 60);

/// True for an updater download folder of `product` old enough to delete.
pub(crate) fn is_stale_updater_dir(name: &str, product: &str, age: Duration) -> bool {
    age >= MIN_AGE
        && name
            .strip_prefix(product)
            .and_then(|rest| rest.strip_prefix('-'))
            .is_some_and(|rest| rest.contains("-updater-"))
}

fn tree_bytes(path: &Path) -> u64 {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return 0;
    };
    if !meta.is_dir() {
        return meta.len();
    }
    fs::read_dir(path)
        .map(|entries| entries.flatten().map(|e| tree_bytes(&e.path())).sum())
        .unwrap_or(0)
}

/// Delete stale updater folders under `temp`; returns (folders, bytes) freed.
pub(crate) fn clean_updater_downloads(temp: &Path, product: &str, now: SystemTime) -> (usize, u64) {
    let Ok(entries) = fs::read_dir(temp) else {
        return (0, 0);
    };
    let mut removed = (0, 0);
    for entry in entries.flatten() {
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let age = meta
            .modified()
            .ok()
            .and_then(|t| now.duration_since(t).ok())
            .unwrap_or_default();
        let name = entry.file_name();
        if !meta.is_dir() || !is_stale_updater_dir(&name.to_string_lossy(), product, age) {
            continue;
        }
        let path = entry.path();
        let bytes = tree_bytes(&path);
        match fs::remove_dir_all(&path) {
            Ok(()) => {
                removed.0 += 1;
                removed.1 += bytes;
            }
            Err(e) => log::warn!("couldn't remove old update {}: {e}", path.display()),
        }
    }
    removed
}

/// Start the cleanup on a background thread so launch never waits on it.
pub(crate) fn spawn_updater_cleanup(product: String) {
    std::thread::spawn(move || {
        let (count, bytes) =
            clean_updater_downloads(&std::env::temp_dir(), &product, SystemTime::now());
        if count > 0 {
            log::info!(
                "removed {count} old update download(s), {:.1} MB",
                bytes as f64 / 1_048_576.0
            );
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_only_this_products_old_updater_folders() {
        let old = Duration::from_secs(60 * 60);
        assert!(is_stale_updater_dir(
            "GG Coder-0.148.2-updater-a1B2c3",
            "GG Coder",
            old
        ));
        assert!(!is_stale_updater_dir(
            "GG Coder-0.148.2-updater-a1B2c3",
            "GG Coder",
            Duration::from_secs(60)
        ));
        assert!(!is_stale_updater_dir(
            "Other App-1.0-updater-x",
            "GG Coder",
            old
        ));
        assert!(!is_stale_updater_dir(
            "GG Coder Beta-1.0-updater-x",
            "GG Coder",
            old
        ));
        assert!(!is_stale_updater_dir("GG Coder-notes", "GG Coder", old));
    }

    #[test]
    fn removes_stale_folders_and_counts_their_bytes() {
        let temp = std::env::temp_dir().join(format!("gg-updater-test-{}", uuid::Uuid::new_v4()));
        let download = temp.join("GG Coder-1.0.0-updater-abc");
        fs::create_dir_all(&download).unwrap();
        fs::write(download.join("GG Coder-1.0.0-installer.exe"), [0u8; 100]).unwrap();
        let unrelated = temp.join("something-else");
        fs::create_dir_all(&unrelated).unwrap();

        let later = SystemTime::now() + Duration::from_secs(60 * 60);
        assert_eq!(
            clean_updater_downloads(&temp, "GG Coder", SystemTime::now()),
            (0, 0)
        );
        assert_eq!(clean_updater_downloads(&temp, "GG Coder", later), (1, 100));
        assert!(!download.exists());
        assert!(unrelated.is_dir());
        fs::remove_dir_all(&temp).ok();
    }
}
