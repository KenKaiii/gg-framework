//! The packed sidecar on Windows. Windows installers ship the sidecar as two
//! tars (scripts/pack-sidecar.mjs) instead of ~8,700 loose files, which an
//! unsigned installer writes slowly enough under antivirus to freeze the PC.
//! This unpacks them once per version under app-local data:
//!
//! ```text
//! sidecar-runtime/<depsKey>/node_modules/
//! sidecar-runtime/<depsKey>/app-<appKey>/app-sidecar.mjs (+ skills, motion, live-preview)
//! ```
//!
//! The sidecar resolves everything by walking up from its own folder, so
//! `app-<appKey>` finds `../node_modules`. Only acts when the packed manifest
//! ships, so macOS and Linux never reach it.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// Resource folder holding the tars and their manifest.
pub(crate) const PACKED_DIR: &str = "sidecar-packed";
const MANIFEST: &str = "manifest.json";
const LAST_USED: &str = "last-used";
const SIDECAR_ENTRY: &str = "app-sidecar.mjs";
/// Runtime folders no launch has used for this long are deleted.
pub(crate) const STALE_AFTER: Duration = Duration::from_secs(2 * 24 * 60 * 60);

#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
pub(crate) struct PackedArchive {
    pub(crate) file: String,
    pub(crate) key: String,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
pub(crate) struct Manifest {
    pub(crate) deps: PackedArchive,
    pub(crate) app: PackedArchive,
}

/// Keys become folder names and files are read from the resource folder, so
/// both must be plain names: no separators, no `..`.
fn valid_key(key: &str) -> bool {
    (1..=64).contains(&key.len()) && key.bytes().all(|b| b.is_ascii_hexdigit())
}

fn valid_file(file: &str) -> bool {
    !file.is_empty()
        && file.ends_with(".tar")
        && file
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.')
        && !file.starts_with('.')
}

pub(crate) fn parse_manifest(text: &str) -> Result<Manifest, String> {
    let manifest: Manifest =
        serde_json::from_str(text).map_err(|e| format!("bad sidecar manifest: {e}"))?;
    for archive in [&manifest.deps, &manifest.app] {
        if !valid_key(&archive.key) || !valid_file(&archive.file) {
            return Err(format!(
                "bad sidecar manifest entry: {} ({})",
                archive.file, archive.key
            ));
        }
    }
    Ok(manifest)
}

/// The packed manifest beside the app's resources, if this build ships one.
pub(crate) fn packed_dir(resource_dir: &Path) -> Option<PathBuf> {
    let dir = resource_dir.join(PACKED_DIR);
    dir.join(MANIFEST).is_file().then_some(dir)
}

/// (`<depsKey>`, `<depsKey>/app-<appKey>`) under `cache_root`.
pub(crate) fn runtime_dirs(cache_root: &Path, manifest: &Manifest) -> (PathBuf, PathBuf) {
    let deps = cache_root.join(&manifest.deps.key);
    let app = deps.join(format!("app-{}", manifest.app.key));
    (deps, app)
}

/// Unpack the packed sidecar if this version hasn't yet, stamp the folders as
/// used, and return the `app-sidecar.mjs` to run.
pub(crate) fn prepare(packed_dir: &Path, cache_root: &Path) -> Result<PathBuf, String> {
    let text = fs::read_to_string(packed_dir.join(MANIFEST))
        .map_err(|e| format!("couldn't read the sidecar manifest: {e}"))?;
    let manifest = parse_manifest(&text)?;
    let (deps_dir, app_dir) = runtime_dirs(cache_root, &manifest);
    fs::create_dir_all(&deps_dir)
        .map_err(|e| format!("couldn't create {}: {e}", deps_dir.display()))?;

    install_archive(
        &packed_dir.join(&manifest.deps.file),
        &deps_dir.join("node_modules"),
        Some("node_modules"),
    )?;
    install_archive(&packed_dir.join(&manifest.app.file), &app_dir, None)?;

    let entry = app_dir.join(SIDECAR_ENTRY);
    if !entry.is_file() {
        return Err(format!("{} is missing after unpacking", entry.display()));
    }
    for dir in [&deps_dir, &app_dir] {
        // Best-effort: a missed stamp only makes cleanup keep a folder longer.
        let _ = fs::write(dir.join(LAST_USED), b"");
    }
    Ok(entry)
}

/// Extract `archive` into `target` unless it is already there. Unpacks into a
/// private `.partial-<pid>` folder and renames it into place, so `target`
/// exists only once complete; a rename that loses to another instance keeps
/// the winner's copy.
fn install_archive(archive: &Path, target: &Path, inner: Option<&str>) -> Result<(), String> {
    if target.is_dir() {
        return Ok(());
    }
    let name = target
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let partial = target.with_file_name(format!("{name}.partial-{}", std::process::id()));
    let _ = remove_tree(&partial);
    let started = std::time::Instant::now();
    let result = unpack(archive, &partial).and_then(|()| {
        let source = match inner {
            Some(inner) => partial.join(inner),
            None => partial.clone(),
        };
        match fs::rename(&source, target) {
            Ok(()) => Ok(()),
            Err(_) if target.is_dir() => Ok(()),
            Err(e) => Err(e),
        }
    });
    let _ = remove_tree(&partial);
    match result {
        Ok(()) => {
            log::info!(
                "unpacked {} → {} in {:.1}s",
                archive.display(),
                target.display(),
                started.elapsed().as_secs_f32()
            );
            Ok(())
        }
        Err(e) => Err(format!("couldn't unpack {}: {e}", archive.display())),
    }
}

fn unpack(archive: &Path, dest: &Path) -> io::Result<()> {
    fs::create_dir_all(dest)?;
    let file = fs::File::open(archive)?;
    // `unpack` refuses entries that would land outside `dest`.
    tar::Archive::new(io::BufReader::new(file)).unpack(dest)
}

/// Remove a folder tree. Windows refuses to delete read-only files, which a
/// tar entry without the write bit leaves behind, so clear that and retry.
fn remove_tree(path: &Path) -> io::Result<()> {
    if !path.exists() {
        return Ok(());
    }
    match fs::remove_dir_all(path) {
        Ok(()) => Ok(()),
        Err(first) => {
            clear_readonly(path);
            fs::remove_dir_all(path).map_err(|_| first)
        }
    }
}

fn clear_readonly(path: &Path) {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return;
    };
    if meta.is_dir() {
        if let Ok(entries) = fs::read_dir(path) {
            for entry in entries.flatten() {
                clear_readonly(&entry.path());
            }
        }
    }
    let mut perm = meta.permissions();
    if perm.readonly() {
        #[allow(clippy::permissions_set_readonly_false)]
        perm.set_readonly(false);
        let _ = fs::set_permissions(path, perm);
    }
}

/// True when a folder last used at `last_used` should be deleted at `now`.
/// A stamp in the future (clock change) never counts as stale.
pub(crate) fn is_stale(last_used: SystemTime, now: SystemTime) -> bool {
    now.duration_since(last_used)
        .is_ok_and(|age| age >= STALE_AFTER)
}

/// When a runtime folder was last used: its stamp, else the folder itself
/// (partial folders and crashed unpacks have no stamp).
fn last_used(dir: &Path) -> Option<SystemTime> {
    fs::metadata(dir.join(LAST_USED))
        .or_else(|_| fs::metadata(dir))
        .and_then(|m| m.modified())
        .ok()
}

/// Delete runtime folders unused for [`STALE_AFTER`], never the ones `keep`
/// (this launch's `app-sidecar.mjs`) lives in. Returns how many were removed.
pub(crate) fn cleanup_stale(cache_root: &Path, keep: &Path, now: SystemTime) -> usize {
    let keep_app = keep.parent();
    let keep_deps = keep_app.and_then(Path::parent);
    let mut removed = 0;
    let mut remove = |dir: &Path| match remove_tree(dir) {
        Ok(()) => removed += 1,
        Err(e) => log::warn!("couldn't remove old sidecar {}: {e}", dir.display()),
    };
    let Ok(entries) = fs::read_dir(cache_root) else {
        return 0;
    };
    for deps in entries.flatten().map(|e| e.path()).filter(|p| p.is_dir()) {
        if Some(deps.as_path()) != keep_deps {
            if last_used(&deps).is_some_and(|t| is_stale(t, now)) {
                remove(&deps);
            }
            continue;
        }
        let Ok(children) = fs::read_dir(&deps) else {
            continue;
        };
        for child in children.flatten().map(|e| e.path()).filter(|p| p.is_dir()) {
            let name = child.file_name().unwrap_or_default().to_string_lossy();
            let ours = name.starts_with("app-") || name.contains(".partial-");
            if ours
                && Some(child.as_path()) != keep_app
                && last_used(&child).is_some_and(|t| is_stale(t, now))
            {
                remove(&child);
            }
        }
    }
    removed
}

/// Versions before the packed sidecar installed it loose as
/// `<resources>/sidecar/`; an update over one leaves those ~8,700 files behind.
/// Removed only when this build ships packed and the folder is really ours.
pub(crate) fn remove_legacy_sidecar(resource_dir: &Path) -> bool {
    let legacy = resource_dir.join("sidecar");
    if packed_dir(resource_dir).is_none() || !legacy.join(SIDECAR_ENTRY).is_file() {
        return false;
    }
    match remove_tree(&legacy) {
        Ok(()) => true,
        Err(e) => {
            log::warn!("couldn't remove the old sidecar folder: {e}");
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDir(PathBuf);
    impl TempDir {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("gg-sidecar-rt-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = remove_tree(&self.0);
        }
    }

    fn write_tar(path: &Path, files: &[(&str, &str)]) {
        let mut builder = tar::Builder::new(fs::File::create(path).unwrap());
        for (name, body) in files {
            let mut header = tar::Header::new_gnu();
            header.set_size(body.len() as u64);
            header.set_mode(0o644);
            header.set_cksum();
            builder
                .append_data(&mut header, name, body.as_bytes())
                .unwrap();
        }
        builder.finish().unwrap();
    }

    fn packed(root: &Path, deps_key: &str, app_key: &str, app_body: &str) -> PathBuf {
        let dir = root.join(PACKED_DIR);
        fs::create_dir_all(&dir).unwrap();
        write_tar(
            &dir.join("deps.tar"),
            &[("node_modules/dep/index.js", "module.exports = 1")],
        );
        write_tar(
            &dir.join("app.tar"),
            &[(SIDECAR_ENTRY, app_body), ("skills/a/SKILL.md", "skill")],
        );
        fs::write(
            dir.join(MANIFEST),
            format!(
                r#"{{"deps":{{"file":"deps.tar","key":"{deps_key}"}},"app":{{"file":"app.tar","key":"{app_key}"}}}}"#
            ),
        )
        .unwrap();
        dir
    }

    fn set_mtime(path: &Path, time: SystemTime) {
        fs::File::options()
            .write(true)
            .open(path)
            .unwrap()
            .set_modified(time)
            .unwrap();
    }

    #[test]
    fn manifest_rejects_keys_and_files_that_could_escape() {
        let ok =
            r#"{"deps":{"file":"deps.tar","key":"ab12"},"app":{"file":"app.tar","key":"cd34"}}"#;
        assert!(parse_manifest(ok).is_ok());
        for bad in [
            r#"{"deps":{"file":"deps.tar","key":"../x"},"app":{"file":"app.tar","key":"cd34"}}"#,
            r#"{"deps":{"file":"../deps.tar","key":"ab12"},"app":{"file":"app.tar","key":"cd34"}}"#,
            r#"{"deps":{"file":"deps.tar","key":""},"app":{"file":"app.tar","key":"cd34"}}"#,
            r#"{"deps":{"file":"deps.tar","key":"ab12"}}"#,
        ] {
            assert!(parse_manifest(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn unpacks_once_into_the_versioned_layout() {
        let tmp = TempDir::new();
        let packed_dir = packed(&tmp.0, "aaaa", "bbbb", "v1");
        let cache = tmp.0.join("runtime");

        let entry = prepare(&packed_dir, &cache).unwrap();
        assert_eq!(
            entry,
            cache.join("aaaa").join("app-bbbb").join(SIDECAR_ENTRY)
        );
        assert_eq!(fs::read_to_string(&entry).unwrap(), "v1");
        assert!(cache.join("aaaa/node_modules/dep/index.js").is_file());
        assert!(cache.join("aaaa/app-bbbb/skills/a/SKILL.md").is_file());
        assert!(cache.join("aaaa").join(LAST_USED).is_file());

        // A second launch keeps the unpacked files instead of re-extracting.
        fs::write(&entry, "edited").unwrap();
        prepare(&packed_dir, &cache).unwrap();
        assert_eq!(fs::read_to_string(&entry).unwrap(), "edited");
        let leftovers: Vec<_> = fs::read_dir(cache.join("aaaa"))
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().contains(".partial-"))
            .collect();
        assert!(leftovers.is_empty());
    }

    #[test]
    fn an_app_only_update_reuses_the_unpacked_dependencies() {
        let tmp = TempDir::new();
        let cache = tmp.0.join("runtime");
        prepare(&packed(&tmp.0, "aaaa", "bbbb", "v1"), &cache).unwrap();
        let marker = cache.join("aaaa/node_modules/dep/marker");
        fs::write(&marker, "").unwrap();

        let entry = prepare(&packed(&tmp.0, "aaaa", "cccc", "v2"), &cache).unwrap();
        assert_eq!(fs::read_to_string(entry).unwrap(), "v2");
        assert!(marker.is_file());
    }

    #[test]
    fn a_broken_archive_fails_without_leaving_a_half_unpacked_runtime() {
        let tmp = TempDir::new();
        let packed_dir = packed(&tmp.0, "aaaa", "bbbb", "v1");
        fs::write(packed_dir.join("app.tar"), vec![7u8; 1024]).unwrap();
        let cache = tmp.0.join("runtime");

        assert!(prepare(&packed_dir, &cache).is_err());
        assert!(!cache.join("aaaa/app-bbbb").exists());
        let names: Vec<_> = fs::read_dir(cache.join("aaaa"))
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        assert!(names.iter().all(|n| !n.contains(".partial-")), "{names:?}");
    }

    #[test]
    fn staleness_needs_two_days_and_ignores_future_stamps() {
        let now = SystemTime::now();
        assert!(!is_stale(now - Duration::from_secs(60 * 60), now));
        assert!(is_stale(now - STALE_AFTER, now));
        assert!(!is_stale(now + Duration::from_secs(60), now));
    }

    #[test]
    fn cleanup_removes_only_stale_runtimes_and_never_the_current_one() {
        let tmp = TempDir::new();
        let cache = tmp.0.join("runtime");
        let old = SystemTime::now() - STALE_AFTER - Duration::from_secs(60);
        prepare(&packed(&tmp.0, "aaaa", "bbbb", "v1"), &cache).unwrap();
        prepare(&packed(&tmp.0, "dddd", "eeee", "v2"), &cache).unwrap();
        let entry = prepare(&packed(&tmp.0, "aaaa", "ffff", "v3"), &cache).unwrap();
        fs::create_dir_all(cache.join("recent/app-1")).unwrap();
        fs::write(cache.join("recent").join(LAST_USED), b"").unwrap();
        for dir in ["aaaa/app-bbbb", "dddd", "aaaa/app-ffff", "aaaa"] {
            set_mtime(&cache.join(dir).join(LAST_USED), old);
        }

        assert_eq!(cleanup_stale(&cache, &entry, SystemTime::now()), 2);
        assert!(!cache.join("aaaa/app-bbbb").exists());
        assert!(!cache.join("dddd").exists());
        assert!(entry.is_file());
        assert!(cache.join("aaaa/node_modules").is_dir());
        assert!(cache.join("recent").is_dir());
    }

    #[test]
    fn legacy_sidecar_is_removed_only_beside_a_packed_build() {
        let tmp = TempDir::new();
        let legacy = tmp.0.join("sidecar");
        fs::create_dir_all(legacy.join("node_modules")).unwrap();
        fs::write(legacy.join(SIDECAR_ENTRY), "old").unwrap();

        assert!(!remove_legacy_sidecar(&tmp.0));
        assert!(legacy.is_dir());

        packed(&tmp.0, "aaaa", "bbbb", "v1");
        assert!(remove_legacy_sidecar(&tmp.0));
        assert!(!legacy.exists());
    }
}
