//! The Agent State / Git engine's native half: asynchronous in-process bare-repo operations on gitoxide.
//!
//! All disk and object-database I/O runs on Node's libuv worker pool via `AsyncTask`, so disk
//! reads, zlib compression/decompression, and object-database writes never block the JavaScript
//! event loop.
//!
//! `NativeRepo` holds an `Arc<gix::ThreadSafeRepository>` opened once per repository handle so
//! packfile indices and repository configuration are reused across calls, while bulk commits stream
//! files straight from disk into the ODB via `gix::objs::Write::write_stream` and extractions write
//! directly to an empty destination directory without routing file bytes through the JS heap.
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::Path;
use std::sync::{Arc, RwLock};

use gix::objs::{Find as _, Write as _};
use napi::bindgen_prelude::{AsyncTask, Buffer};
use napi::{Env, Error, Result, Status, Task};
use napi_derive::napi;

/// Decodes standard padded base64 into raw bytes for small in-memory commit blobs passed across
/// N-API as immutable UTF-8 strings (avoiding any `unsafe` `ArrayBuffer` backing-store access).
fn decode_base64(input: &str) -> Result<Vec<u8>> {
    let bytes = input.as_bytes();
    if bytes.is_empty() {
        return Ok(Vec::new());
    }
    if bytes.len() % 4 != 0 {
        return Err(git_err("INVALID_PATH", "invalid base64 length"));
    }
    let val = |b: u8| -> Option<u8> {
        match b {
            b'A'..=b'Z' => Some(b - b'A'),
            b'a'..=b'z' => Some(b - b'a' + 26),
            b'0'..=b'9' => Some(b - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    };
    let pad = bytes.iter().rev().take(2).take_while(|&&b| b == b'=').count();
    let mut out = Vec::with_capacity((bytes.len() / 4) * 3 - pad);
    for (idx, chunk) in bytes.chunks_exact(4).enumerate() {
        let is_last = (idx + 1) * 4 == bytes.len();
        let a = val(chunk[0]).ok_or_else(|| git_err("INVALID_PATH", "invalid base64 byte"))?;
        let b = val(chunk[1]).ok_or_else(|| git_err("INVALID_PATH", "invalid base64 byte"))?;
        if chunk[2] == b'=' {
            if !is_last || chunk[3] != b'=' {
                return Err(git_err("INVALID_PATH", "invalid base64 padding"));
            }
            out.push((a << 2) | (b >> 4));
        } else {
            let c = val(chunk[2]).ok_or_else(|| git_err("INVALID_PATH", "invalid base64 byte"))?;
            out.push((a << 2) | (b >> 4));
            if chunk[3] == b'=' {
                if !is_last {
                    return Err(git_err("INVALID_PATH", "invalid base64 padding"));
                }
                out.push((b << 4) | (c >> 2));
            } else {
                let d = val(chunk[3]).ok_or_else(|| git_err("INVALID_PATH", "invalid base64 byte"))?;
                out.push((b << 4) | (c >> 2));
                out.push((c << 6) | d);
            }
        }
    }
    Ok(out)
}

/// Structured error encoded for TypeScript `GitError` decoding.
fn git_err(code: &str, message: impl std::fmt::Display) -> Error {
    Error::new(Status::GenericFailure, format!("GIT_ERROR:{code}:{message}"))
}

fn refuse(message: String) -> Error {
    Error::new(Status::GenericFailure, message)
}

/// git's zone: `+hhmm` east of UTC, from the harness's offset in minutes.
fn zone_of(offset_minutes: f64) -> String {
    let offset = offset_minutes as i64;
    let abs = offset.abs();
    format!(
        "{}{:02}{:02}",
        if offset < 0 { "-" } else { "+" },
        abs / 60,
        abs % 60
    )
}

fn oid_of(hex: &str) -> Result<gix::hash::ObjectId> {
    gix::hash::ObjectId::from_hex(hex.as_bytes()).map_err(|e| {
        Error::new(
            Status::InvalidArg,
            format!("not a full hex object id: {hex} ({e})"),
        )
    })
}

fn is_safe_rel_path(rel: &str) -> bool {
    if rel.is_empty() || rel.starts_with('/') || rel.ends_with('/') || rel.contains('\\') || rel.contains('\0') {
        return false;
    }
    rel.split('/').all(|seg| !seg.is_empty() && seg != "." && seg != ".." && !seg.eq_ignore_ascii_case(".git"))
}

fn is_platform_extractable_path(rel: &str) -> bool {
    if !is_safe_rel_path(rel) {
        return false;
    }
    if !Path::new(rel)
        .components()
        .all(|c| matches!(c, std::path::Component::Normal(_)))
    {
        return false;
    }
    #[cfg(windows)]
    {
        for seg in rel.split('/') {
            if seg.ends_with(' ') || seg.ends_with('.') {
                return false;
            }
            if seg.bytes().any(|b| b < 0x20 || matches!(b, b'<' | b'>' | b':' | b'"' | b'|' | b'?' | b'*')) {
                return false;
            }
            let stem = seg.split('.').next().unwrap_or("").trim_end_matches(' ');
            let upper = stem.to_uppercase();
            if matches!(
                upper.as_str(),
                "CON" | "PRN" | "AUX" | "NUL"
                    | "COM1" | "COM2" | "COM3" | "COM4" | "COM5" | "COM6" | "COM7" | "COM8" | "COM9"
                    | "COM\u{00B9}" | "COM\u{00B2}" | "COM\u{00B3}"
                    | "LPT1" | "LPT2" | "LPT3" | "LPT4" | "LPT5" | "LPT6" | "LPT7" | "LPT8" | "LPT9"
                    | "LPT\u{00B9}" | "LPT\u{00B2}" | "LPT\u{00B3}"
            ) {
                return false;
            }
        }
    }
    true
}

fn join_prefix(prefix: &str, rel: &str) -> String {
    if prefix.is_empty() {
        rel.to_string()
    } else if rel.is_empty() {
        prefix.to_string()
    } else {
        format!("{prefix}/{rel}")
    }
}

struct ExactLenReader {
    file: File,
    expected: u64,
    read: u64,
}

impl Read for ExactLenReader {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let n = self.file.read(buf)?;
        self.read += n as u64;
        if self.read > self.expected {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "SOURCE_CHANGED: file grew during read",
            ));
        }
        if n == 0 && self.read < self.expected {
            return Err(io::Error::new(
                io::ErrorKind::UnexpectedEof,
                "SOURCE_CHANGED: file shrank during read",
            ));
        }
        Ok(n)
    }
}

fn write_blob_from_file(repo: &gix::Repository, path: &str) -> Result<gix::hash::ObjectId> {
    let lmeta = fs::symlink_metadata(path)
        .map_err(|e| git_err("IO_ERROR", format!("cannot stat {path}: {e}")))?;
    if !lmeta.file_type().is_file() {
        return Err(git_err("IO_ERROR", format!("{path} is not a regular file")));
    }
    let file = File::open(path)
        .map_err(|e| git_err("IO_ERROR", format!("cannot open {path}: {e}")))?;
    let meta_before = file
        .metadata()
        .map_err(|e| git_err("IO_ERROR", format!("cannot stat {path}: {e}")))?;
    if !meta_before.file_type().is_file() {
        return Err(git_err("IO_ERROR", format!("{path} is not a regular file")));
    }
    let expected = meta_before.len();
    let mtime_before = meta_before.modified().ok();
    let mut reader = ExactLenReader {
        file,
        expected,
        read: 0,
    };
    let oid = repo
        .objects
        .write_stream(gix::objs::Kind::Blob, expected, &mut reader)
        .map_err(|e| {
            let msg = e.to_string();
            if msg.contains("SOURCE_CHANGED") {
                git_err("SOURCE_CHANGED", format!("{path} changed during read: {msg}"))
            } else {
                git_err("IO_ERROR", format!("cannot write blob from {path}: {msg}"))
            }
        })?;
    if reader.read != expected {
        return Err(git_err(
            "SOURCE_CHANGED",
            format!("{path} size changed during read (expected {expected}, read {})", reader.read),
        ));
    }
    let mut extra = [0u8; 1];
    match reader.file.read(&mut extra) {
        Ok(0) => {}
        Ok(_) => {
            return Err(git_err(
                "SOURCE_CHANGED",
                format!("{path} grew during read (expected {expected})"),
            ));
        }
        Err(e) => return Err(git_err("IO_ERROR", format!("cannot verify EOF of {path}: {e}"))),
    }
    let meta_after = reader
        .file
        .metadata()
        .map_err(|e| git_err("SOURCE_CHANGED", format!("{path} stat failed after read: {e}")))?;
    if meta_after.len() != expected || meta_after.modified().ok() != mtime_before {
        return Err(git_err("SOURCE_CHANGED", format!("{path} changed during read")));
    }
    // Also re-stat the path itself so an atomic rename replacing `path` mid-stream is caught.
    let path_after = fs::symlink_metadata(path)
        .map_err(|e| git_err("SOURCE_CHANGED", format!("{path} changed during read: {e}")))?;
    if !path_after.file_type().is_file()
        || path_after.len() != expected
        || path_after.modified().ok() != mtime_before
    {
        return Err(git_err("SOURCE_CHANGED", format!("{path} changed during read")));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt as _;
        if path_after.dev() != meta_before.dev() || path_after.ino() != meta_before.ino() {
            return Err(git_err("SOURCE_CHANGED", format!("{path} replaced during read")));
        }
    }
    Ok(oid)
}

struct CommitMeta {
    tree_id: gix::hash::ObjectId,
    first_parent: Option<gix::hash::ObjectId>,
    committer_time: i64,
    committer: gix::actor::Signature,
}

fn read_commit_meta(
    repo: &gix::Repository,
    commit_id: gix::hash::ObjectId,
) -> Result<Option<CommitMeta>> {
    let Some(hdr) = repo
        .try_find_header(commit_id)
        .map_err(|e| git_err("REPO_CORRUPT", format!("cannot read commit header {commit_id}: {e}")))?
    else {
        return Ok(None);
    };
    if hdr.kind() != gix::objs::Kind::Commit {
        return Err(git_err(
            "INVALID_OID",
            format!("object {commit_id} is a {}, not a commit", hdr.kind()),
        ));
    }
    let commit = repo
        .find_object(commit_id)
        .map_err(|e| git_err("REPO_CORRUPT", format!("cannot read commit {commit_id}: {e}")))?
        .into_commit();
    let decoded = commit
        .decode()
        .map_err(|e| git_err("REPO_CORRUPT", format!("commit {commit_id} malformed: {e}")))?;
    let tree_id = decoded.tree();
    let first_parent = decoded.parents().next();
    let committer_ref = decoded
        .committer()
        .map_err(|e| git_err("REPO_CORRUPT", format!("commit {commit_id} committer invalid: {e}")))?;
    let committer_time = committer_ref.seconds();
    let committer = committer_ref
        .to_owned()
        .map_err(|e| git_err("REPO_CORRUPT", format!("commit {commit_id} committer invalid: {e}")))?;
    Ok(Some(CommitMeta {
        tree_id,
        first_parent,
        committer_time,
        committer,
    }))
}

fn subtree_oid_from_tree(
    repo: &gix::Repository,
    root_tree_id: gix::hash::ObjectId,
    prefix: &str,
) -> Result<Option<gix::hash::ObjectId>> {
    let mut tree_id = root_tree_id;
    if !prefix.is_empty() {
        for segment in prefix.split('/') {
            let tree = repo
                .find_tree(tree_id)
                .map_err(|e| git_err("REPO_CORRUPT", format!("tree {tree_id} missing: {e}")))?;
            let decoded = tree
                .decode()
                .map_err(|e| git_err("REPO_CORRUPT", format!("tree {tree_id} malformed: {e}")))?;
            let mut found = None;
            for entry in decoded.entries {
                if entry.filename == segment.as_bytes() {
                    if entry.mode.is_tree() {
                        found = Some(entry.oid.to_owned());
                    }
                    break;
                }
            }
            match found {
                Some(next) => tree_id = next,
                None => return Ok(None),
            }
        }
    }
    let final_tree = repo
        .find_tree(tree_id)
        .map_err(|e| git_err("REPO_CORRUPT", format!("tree {tree_id} missing or invalid: {e}")))?;
    final_tree
        .decode()
        .map_err(|e| git_err("REPO_CORRUPT", format!("tree {tree_id} malformed: {e}")))?;
    Ok(Some(tree_id))
}

fn subtree_oid(
    repo: &gix::Repository,
    commit_id: gix::hash::ObjectId,
    prefix: &str,
) -> Result<Option<gix::hash::ObjectId>> {
    let Some(meta) = read_commit_meta(repo, commit_id)? else {
        return Ok(None);
    };
    subtree_oid_from_tree(repo, meta.tree_id, prefix)
}

#[napi(object)]
pub struct NativeTreeEntry {
    pub rel: String,
    pub oid: String,
    pub mode: String,
    pub size: Option<f64>,
}

fn collect_tree_entries(
    repo: &gix::Repository,
    root_tree_id: gix::hash::ObjectId,
    root_base: &str,
    with_size: bool,
    only_set: Option<&HashSet<&str>>,
    out: &mut Vec<NativeTreeEntry>,
) -> Result<()> {
    enum Step {
        Enter(gix::hash::ObjectId, String),
        File(NativeTreeEntry),
        Leave(gix::hash::ObjectId),
    }
    let only_prefixes: Option<HashSet<String>> = only_set.map(|set| {
        let mut prefixes = HashSet::new();
        for p in set {
            let mut cur = String::new();
            let parts: Vec<&str> = p.split('/').collect();
            for seg in &parts[..parts.len().saturating_sub(1)] {
                if !cur.is_empty() {
                    cur.push('/');
                }
                cur.push_str(seg);
                prefixes.insert(cur.clone());
            }
        }
        prefixes
    });
    let mut stack = vec![Step::Enter(root_tree_id, root_base.to_string())];
    let mut active = HashSet::new();
    while let Some(step) = stack.pop() {
        match step {
            Step::Leave(id) => {
                active.remove(&id);
            }
            Step::File(entry) => {
                out.push(entry);
            }
            Step::Enter(tree_id, base) => {
                if !active.insert(tree_id) {
                    return Err(git_err("REPO_CORRUPT", format!("cyclic tree detected at {tree_id}")));
                }
                stack.push(Step::Leave(tree_id));
                let tree = repo
                    .find_tree(tree_id)
                    .map_err(|e| git_err("REPO_CORRUPT", format!("tree {tree_id} missing: {e}")))?;
                let decoded = tree
                    .decode()
                    .map_err(|e| git_err("REPO_CORRUPT", format!("tree {tree_id} malformed: {e}")))?;
                let mut children: Vec<Step> = Vec::new();
                for entry in decoded.entries {
                    let kind = entry.mode.kind();
                    if !matches!(
                        kind,
                        gix::object::tree::EntryKind::Tree
                            | gix::object::tree::EntryKind::Blob
                            | gix::object::tree::EntryKind::BlobExecutable
                    ) {
                        // Skip symlinks (120000) and submodules/gitlinks (160000) per contract.
                        continue;
                    }
                    let name = match std::str::from_utf8(entry.filename.as_ref()) {
                        Ok(s) => s,
                        Err(_) => {
                            if only_set.is_some() {
                                continue;
                            }
                            return Err(git_err(
                                "INVALID_PATH",
                                format!("non-UTF-8 entry name in tree {tree_id}"),
                            ));
                        }
                    };
                    if name.is_empty()
                        || name == "."
                        || name == ".."
                        || name.contains('/')
                        || name.contains('\0')
                    {
                        if only_set.is_some() {
                            continue;
                        }
                        return Err(git_err(
                            "INVALID_PATH",
                            format!("malformed tree entry name {name:?} in tree {tree_id}"),
                        ));
                    }
                    let rel = if base.is_empty() {
                        name.to_string()
                    } else {
                        format!("{base}/{name}")
                    };
                    if kind == gix::object::tree::EntryKind::Tree {
                        if let Some(ref prefixes) = only_prefixes {
                            if !prefixes.contains(rel.as_str()) {
                                continue;
                            }
                        }
                        children.push(Step::Enter(entry.oid.to_owned(), rel));
                    } else {
                        if let Some(set) = only_set {
                            if !set.contains(rel.as_str()) {
                                continue;
                            }
                        }
                        let oid = entry.oid.to_owned();
                        let mode = if kind == gix::object::tree::EntryKind::BlobExecutable {
                            "100755".to_string()
                        } else {
                            "100644".to_string()
                        };
                        let size = if with_size {
                            let hdr = repo
                                .find_header(oid)
                                .map_err(|e| git_err("REPO_CORRUPT", format!("object {oid} missing: {e}")))?;
                            if hdr.kind() != gix::objs::Kind::Blob {
                                return Err(git_err(
                                    "REPO_CORRUPT",
                                    format!("tree entry {rel} points to {}, not blob", hdr.kind()),
                                ));
                            }
                            Some(hdr.size() as f64)
                        } else {
                            None
                        };
                        children.push(Step::File(NativeTreeEntry {
                            rel,
                            oid: oid.to_string(),
                            mode,
                            size,
                        }));
                    }
                }
                for child in children.into_iter().rev() {
                    stack.push(child);
                }
            }
        }
    }
    Ok(())
}

#[napi(object)]
pub struct NativeHeadInfo {
    pub ref_name: String,
    pub commit: Option<String>,
}

fn parse_symref(line: &str) -> Option<&str> {
    let rest = line.strip_prefix("ref:")?;
    let target = rest.trim_start_matches(|c| c == ' ' || c == '\t');
    if rest.len() == target.len() || target.is_empty() {
        None
    } else {
        Some(target)
    }
}

fn resolve_head_sync(repo: &gix::Repository) -> Result<NativeHeadInfo> {
    let gitdir = repo.git_dir();
    let head_raw = fs::read_to_string(gitdir.join("HEAD"))
        .map_err(|e| git_err("INVALID_REF", format!("cannot read HEAD in {}: {e}", gitdir.display())))?;
    let head_line = head_raw.trim_end_matches(|c| c == '\r' || c == '\n');
    let mut ref_name = parse_symref(head_line)
        .ok_or_else(|| git_err("INVALID_REF", format!("{} has a detached or unreadable HEAD", gitdir.display())))?
        .to_string();
    if !ref_name.starts_with("refs/") {
        return Err(git_err("INVALID_REF", format!("invalid ref name {ref_name}")));
    }
    gix::refs::FullName::try_from(ref_name.as_str())
        .map_err(|e| git_err("INVALID_REF", format!("invalid ref name {ref_name}: {e}")))?;

    let fresh = gix::open_opts(gitdir, gix::open::Options::isolated().open_path_as_is(true))
        .map_err(|e| git_err("IO_ERROR", format!("cannot refresh repo {}: {e}", gitdir.display())))?;

    for _depth in 0..8 {
        if !ref_name.starts_with("refs/") {
            return Err(git_err("INVALID_REF", format!("invalid ref name {ref_name}")));
        }
        let full_name = gix::refs::FullName::try_from(ref_name.as_str())
            .map_err(|e| git_err("INVALID_REF", format!("invalid ref name {ref_name}: {e}")))?;
        let found = fresh
            .try_find_reference(&full_name)
            .map_err(|e| git_err("INVALID_REF", format!("cannot resolve {ref_name}: {e}")))?;
        match found {
            None => {
                return Ok(NativeHeadInfo {
                    ref_name,
                    commit: None,
                });
            }
            Some(r) => match r.target() {
                gix::refs::TargetRef::Symbolic(sym) => {
                    ref_name = std::str::from_utf8(sym.as_bstr().as_ref())
                        .map_err(|_| {
                            git_err("INVALID_REF", format!("{ref_name} targets a non-UTF-8 symbolic ref"))
                        })?
                        .to_string();
                }
                gix::refs::TargetRef::Object(id) => {
                    let oid = id.to_owned();
                    let meta = read_commit_meta(&fresh, oid).map_err(|_| {
                        git_err("INVALID_REF", format!("{ref_name} does not point to a valid commit"))
                    })?;
                    if meta.is_none() {
                        return Err(git_err(
                            "INVALID_REF",
                            format!("{ref_name} points to missing commit {oid}"),
                        ));
                    }
                    return Ok(NativeHeadInfo {
                        ref_name,
                        commit: Some(oid.to_string()),
                    });
                }
            },
        }
    }
    Err(git_err("INVALID_REF", "symbolic ref chain too deep starting from HEAD"))
}

#[napi(object)]
pub struct NativeHistoryEntry {
    pub commit: String,
    pub tree: String,
    pub committer_time: f64,
}

fn walk_history_sync(
    repo: &gix::Repository,
    from_commit: &str,
    prefix: &str,
    limit: usize,
    max_walk: usize,
) -> Result<Vec<NativeHistoryEntry>> {
    let mut out = Vec::new();
    let start_id = oid_of(from_commit).map_err(|e| git_err("INVALID_OID", e.reason))?;
    if !prefix.is_empty() && !is_safe_rel_path(prefix) {
        return Err(git_err("INVALID_PATH", format!("unsafe prefix: {prefix}")));
    }
    if limit == 0 || max_walk == 0 {
        return Ok(out);
    }
    let shallow_set: HashSet<gix::hash::ObjectId> = repo
        .shallow_commits()
        .map_err(|e| git_err("REPO_CORRUPT", format!("cannot read shallow commits: {e}")))?
        .map(|s| s.iter().copied().collect())
        .unwrap_or_default();
    let Some(start_meta) = read_commit_meta(repo, start_id)? else {
        return Ok(out);
    };
    let mut cur = Some((start_id, start_meta));
    let mut tree = subtree_oid_from_tree(repo, cur.as_ref().unwrap().1.tree_id, prefix)?;
    let current = tree;
    let mut oldest: Option<(gix::hash::ObjectId, i64)> = None;
    let mut walked = 0usize;

    while let (Some((curr_oid, curr_meta)), Some(curr_tree)) = (cur.take(), tree) {
        if out.len() >= limit || walked >= max_walk {
            break;
        }
        walked += 1;
        oldest = Some((curr_oid, curr_meta.committer_time));
        let parent = if shallow_set.contains(&curr_oid) {
            None
        } else {
            curr_meta.first_parent
        };
        let (next_cur, before) = match parent {
            Some(_) if walked >= max_walk => break,
            Some(p) => {
                let parent_meta = read_commit_meta(repo, p)
                    .map_err(|e| {
                        git_err(
                            "REPO_CORRUPT",
                            format!("parent commit {p} of {curr_oid} is invalid: {}", e.reason),
                        )
                    })?
                    .ok_or_else(|| {
                        git_err(
                            "REPO_CORRUPT",
                            format!("parent commit {p} of {curr_oid} is missing"),
                        )
                    })?;
                let parent_sub = subtree_oid_from_tree(repo, parent_meta.tree_id, prefix).map_err(|e| {
                    git_err(
                        "REPO_CORRUPT",
                        format!("parent tree of {p} is invalid: {}", e.reason),
                    )
                })?;
                (Some((p, parent_meta)), parent_sub)
            }
            None => (None, None),
        };
        if before != Some(curr_tree) {
            out.push(NativeHistoryEntry {
                commit: curr_oid.to_string(),
                tree: curr_tree.to_string(),
                committer_time: curr_meta.committer_time as f64,
            });
        }
        cur = next_cur;
        tree = before;
    }

    if out.is_empty() {
        if let (Some(curr_tree), Some((old_commit, old_time))) = (current, oldest) {
            out.push(NativeHistoryEntry {
                commit: old_commit.to_string(),
                tree: curr_tree.to_string(),
                committer_time: old_time as f64,
            });
        }
    }
    Ok(out)
}

#[napi(object)]
pub struct NativeExtractResult {
    pub files: Vec<String>,
    pub total_bytes: f64,
}

fn extract_tree_sync(
    repo: &gix::Repository,
    commit_oid: &str,
    prefix: &str,
    dest_dir: &str,
    only_paths: Option<&[String]>,
) -> Result<NativeExtractResult> {
    let commit_id = oid_of(commit_oid).map_err(|e| git_err("INVALID_OID", e.reason))?;
    if !prefix.is_empty() && !is_safe_rel_path(prefix) {
        return Err(git_err("INVALID_PATH", format!("unsafe prefix: {prefix}")));
    }
    let only_set: Option<HashSet<&str>> = match only_paths {
        Some(paths) => {
            let mut set = HashSet::with_capacity(paths.len());
            for p in paths {
                if !is_safe_rel_path(p) {
                    return Err(git_err("INVALID_PATH", format!("unsafe onlyPaths entry: {p}")));
                }
                set.insert(p.as_str());
            }
            Some(set)
        }
        None => None,
    };

    let mut norm_dest = dest_dir;
    while norm_dest.len() > 1
        && (norm_dest.ends_with('/') || (cfg!(windows) && norm_dest.ends_with('\\')))
    {
        let without = &norm_dest[..norm_dest.len() - 1];
        if cfg!(windows) && without.ends_with(':') {
            break;
        }
        norm_dest = without;
    }
    let dest = Path::new(norm_dest);
    match fs::symlink_metadata(dest) {
        Ok(meta) => {
            if !meta.file_type().is_dir() {
                return Err(git_err(
                    "DEST_NOT_EMPTY",
                    format!("{dest_dir} exists and is not a real directory"),
                ));
            }
            let mut rd = fs::read_dir(dest)
                .map_err(|e| git_err("IO_ERROR", format!("cannot read {dest_dir}: {e}")))?;
            if rd.next().is_some() {
                return Err(git_err("DEST_NOT_EMPTY", format!("{dest_dir} is not empty")));
            }
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            fs::create_dir_all(dest)
                .map_err(|e| git_err("IO_ERROR", format!("cannot create {dest_dir}: {e}")))?;
        }
        Err(e) => return Err(git_err("IO_ERROR", format!("cannot stat {dest_dir}: {e}"))),
    }

    let Some(tree_id) = subtree_oid(repo, commit_id, prefix)? else {
        return Ok(NativeExtractResult {
            files: Vec::new(),
            total_bytes: 0.0,
        });
    };
    let mut entries = Vec::new();
    collect_tree_entries(repo, tree_id, "", false, only_set.as_ref(), &mut entries)?;
    let selected: Vec<NativeTreeEntry> = match only_set {
        Some(ref set) => entries
            .into_iter()
            .filter(|e| set.contains(e.rel.as_str()))
            .collect(),
        None => entries,
    };
    for entry in &selected {
        if !is_platform_extractable_path(&entry.rel) {
            return Err(git_err(
                "INVALID_PATH",
                format!("unsafe or unextractable tree entry path: {}", entry.rel),
            ));
        }
    }

    let mut created_dirs: HashSet<String> = HashSet::new();
    let mut files = Vec::with_capacity(selected.len());
    let mut total_bytes: u64 = 0;
    let mut blob_buf: Vec<u8> = Vec::new();

    for entry in selected {
        let blob_id = oid_of(&entry.oid).map_err(|e| git_err("REPO_CORRUPT", e.reason))?;
        let hdr = repo
            .find_header(blob_id)
            .map_err(|e| git_err("REPO_CORRUPT", format!("blob {blob_id} invalid or missing: {e}")))?;
        if hdr.kind() != gix::objs::Kind::Blob {
            return Err(git_err(
                "REPO_CORRUPT",
                format!("tree entry {} points to {}, not blob", entry.rel, hdr.kind()),
            ));
        }
        let expected_size = usize::try_from(hdr.size()).map_err(|_| {
            git_err("IO_ERROR", format!("blob {blob_id} exceeds addressable memory ({} bytes)", hdr.size()))
        })?;
        blob_buf.clear();
        blob_buf.try_reserve_exact(expected_size).map_err(|e| {
            git_err("IO_ERROR", format!("cannot allocate {expected_size} bytes for blob {blob_id}: {e}"))
        })?;
        let obj = repo
            .objects
            .try_find(&blob_id, &mut blob_buf)
            .map_err(|e| git_err("REPO_CORRUPT", format!("blob {blob_id} invalid or unreadable: {e}")))?
            .ok_or_else(|| git_err("REPO_CORRUPT", format!("blob {blob_id} missing")))?;
        if obj.kind != gix::objs::Kind::Blob {
            return Err(git_err(
                "REPO_CORRUPT",
                format!("tree entry {} points to {}, not blob", entry.rel, obj.kind),
            ));
        }

        let parts: Vec<&str> = entry.rel.split('/').collect();
        let mut cur_path = dest.to_path_buf();
        let mut rel_dir = String::new();
        for seg in &parts[..parts.len() - 1] {
            if !rel_dir.is_empty() {
                rel_dir.push('/');
            }
            rel_dir.push_str(seg);
            cur_path.push(seg);
            if !created_dirs.contains(&rel_dir) {
                if let Err(e) = fs::create_dir(&cur_path) {
                    if e.kind() == io::ErrorKind::AlreadyExists {
                        return Err(git_err(
                            "INVALID_PATH",
                            format!("directory path or case collision at {rel_dir}"),
                        ));
                    }
                    if matches!(e.raw_os_error(), Some(36) | Some(63) | Some(206)) {
                        return Err(git_err("INVALID_PATH", format!("path too long at {rel_dir}: {e}")));
                    }
                    return Err(git_err("IO_ERROR", format!("cannot create dir for {}: {e}", entry.rel)));
                }
                created_dirs.insert(rel_dir.clone());
            }
        }
        let target = cur_path.join(parts.last().unwrap());
        let mut open_opts = fs::OpenOptions::new();
        open_opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            open_opts.mode(if entry.mode == "100755" { 0o777 } else { 0o666 });
        }
        let mut f = open_opts.open(&target).map_err(|e| {
            if e.kind() == io::ErrorKind::AlreadyExists {
                git_err("INVALID_PATH", format!("path or case collision at {}", entry.rel))
            } else if matches!(e.raw_os_error(), Some(36) | Some(63) | Some(206)) {
                git_err("INVALID_PATH", format!("path too long at {}: {e}", entry.rel))
            } else {
                git_err("IO_ERROR", format!("cannot create {}: {e}", target.display()))
            }
        })?;
        f.write_all(obj.data)
            .map_err(|e| git_err("IO_ERROR", format!("cannot write {}: {e}", target.display())))?;

        total_bytes += obj.data.len() as u64;
        if blob_buf.capacity() > 4 * 1024 * 1024 {
            blob_buf = Vec::new();
        }
        files.push(entry.rel);
    }

    Ok(NativeExtractResult {
        files,
        total_bytes: total_bytes as f64,
    })
}

#[napi(object)]
pub struct IdentityInput {
    pub name: String,
    pub email: String,
    /// Whole seconds since the epoch.
    pub when_seconds: f64,
    /// The zone as minutes east of UTC.
    pub when_offset_minutes: f64,
}

#[napi(object)]
pub struct RepoCommitFileInput {
    pub rel: String,
    /// Present for `kind: "file"` (direct streaming from disk).
    pub file_path: Option<String>,
    /// Present for `kind: "bytes"` (base64-encoded immutable JS string).
    pub body_base64: Option<String>,
    /// "100644" (default) or "100755".
    pub mode: Option<String>,
}

#[napi(object)]
pub struct RepoCommitInput {
    pub ref_name: Option<String>,
    pub parent: Option<String>,
    pub prefix: String,
    pub change_kind: String,
    pub files: Option<Vec<RepoCommitFileInput>>,
    pub remove: Option<Vec<String>>,
    pub message: String,
    pub author: IdentityInput,
    pub committer: IdentityInput,
}

struct OwnedRepoCommitFile {
    rel: String,
    file_path: Option<String>,
    body_base64: Option<String>,
    mode: Option<String>,
}

struct OwnedRepoCommitInput {
    ref_name: Option<String>,
    parent: Option<String>,
    prefix: String,
    change_kind: String,
    files: Option<Vec<OwnedRepoCommitFile>>,
    remove: Option<Vec<String>>,
    message: String,
    author: IdentityInput,
    committer: IdentityInput,
}

impl From<RepoCommitInput> for OwnedRepoCommitInput {
    fn from(input: RepoCommitInput) -> Self {
        Self {
            ref_name: input.ref_name,
            parent: input.parent,
            prefix: input.prefix,
            change_kind: input.change_kind,
            files: input.files.map(|fs| {
                fs.into_iter()
                    .map(|f| OwnedRepoCommitFile {
                        rel: f.rel,
                        file_path: f.file_path,
                        body_base64: f.body_base64,
                        mode: f.mode,
                    })
                    .collect()
            }),
            remove: input.remove,
            message: input.message,
            author: input.author,
            committer: input.committer,
        }
    }
}

#[napi(object)]
pub struct NativePreparedCommit {
    pub commit: String,
    pub tree: String,
}

fn sanitize_ident_field(s: &str) -> String {
    s.chars()
        .filter(|c| !matches!(c, '\0' | '\r' | '\n' | '<' | '>'))
        .collect()
}

fn signature_of(identity: &IdentityInput) -> Result<gix::actor::Signature> {
    let time_str = format!(
        "{} {}",
        identity.when_seconds as i64,
        zone_of(identity.when_offset_minutes)
    );
    let name = sanitize_ident_field(&identity.name);
    let email = sanitize_ident_field(&identity.email);
    let sig_ref = gix::actor::SignatureRef {
        name: name.as_bytes().into(),
        email: email.as_bytes().into(),
        time: &time_str,
    };
    sig_ref
        .to_owned()
        .map_err(|e| git_err("INVALID_PATH", format!("invalid signature time: {e}")))
}

fn check_prefix_ancestors(
    repo: &gix::Repository,
    root_tree: gix::hash::ObjectId,
    prefix: &str,
    removing_only: bool,
    allow_replace_terminal_file: bool,
) -> Result<bool> {
    if prefix.is_empty() {
        return Ok(true);
    }
    let segs: Vec<&str> = prefix.split('/').collect();
    let mut cur_tree = root_tree;
    for (idx, segment) in segs.iter().enumerate() {
        let is_last = idx + 1 == segs.len();
        let tree = repo
            .find_tree(cur_tree)
            .map_err(|e| git_err("REPO_CORRUPT", format!("tree {cur_tree} missing: {e}")))?;
        let decoded = tree
            .decode()
            .map_err(|e| git_err("REPO_CORRUPT", format!("tree {cur_tree} malformed: {e}")))?;
        let mut found = None;
        for entry in decoded.entries {
            if entry.filename == segment.as_bytes() {
                found = Some((entry.mode.is_tree(), entry.oid.to_owned()));
                break;
            }
        }
        match found {
            None => return Ok(false),
            Some((true, next)) => cur_tree = next,
            Some((false, _)) => {
                if is_last && allow_replace_terminal_file {
                    return Ok(true);
                }
                if removing_only {
                    return Ok(false);
                }
                return Err(git_err(
                    "INVALID_PATH",
                    format!("prefix {prefix} conflicts with existing file {segment}"),
                ));
            }
        }
    }
    Ok(true)
}

fn prepare_commit_sync(
    repo: &gix::Repository,
    input: &OwnedRepoCommitInput,
) -> Result<NativePreparedCommit> {
    if let Some(ref ref_name) = input.ref_name {
        if !ref_name.starts_with("refs/") {
            return Err(git_err("INVALID_REF", format!("invalid ref name {ref_name}")));
        }
        gix::refs::FullName::try_from(ref_name.as_str())
            .map_err(|e| git_err("INVALID_REF", format!("invalid ref name {ref_name}: {e}")))?;
    }
    if !input.prefix.is_empty() && !is_safe_rel_path(&input.prefix) {
        return Err(git_err("INVALID_PATH", format!("unsafe prefix: {}", input.prefix)));
    }

    let (parent, parent_tree) = match input.parent.as_deref() {
        Some(hex) => {
            let pid = oid_of(hex).map_err(|e| git_err("INVALID_OID", e.reason))?;
            let meta = read_commit_meta(repo, pid)?
                .ok_or_else(|| git_err("PARENT_NOT_FOUND", format!("parent {hex} not found")))?;
            (Some(pid), meta.tree_id)
        }
        None => (None, gix::hash::ObjectId::empty_tree(repo.object_hash())),
    };

    let foundation = if input.change_kind == "replace" && input.prefix.is_empty() {
        gix::hash::ObjectId::empty_tree(repo.object_hash())
    } else {
        parent_tree
    };

    let removing_only = matches!(input.change_kind.as_str(), "replace" | "patch")
        && input.files.as_ref().map_or(true, |f| f.is_empty());
    let allow_replace_terminal_file = input.change_kind == "replace" && !removing_only;
    let prefix_exists = if parent.is_some() {
        check_prefix_ancestors(
            repo,
            foundation,
            &input.prefix,
            removing_only,
            allow_replace_terminal_file,
        )?
    } else {
        false
    };

    let mut editor = repo
        .edit_tree(foundation)
        .map_err(|e| git_err("REPO_CORRUPT", format!("cannot edit tree: {e}")))?;

    let validate_files = |files: &[OwnedRepoCommitFile]| -> Result<()> {
        let mut seen_files: HashSet<&str> = HashSet::new();
        let mut seen_dirs: HashSet<&str> = HashSet::new();
        for file in files {
            if !is_safe_rel_path(&file.rel) {
                return Err(git_err("INVALID_PATH", format!("unsafe path: {}", file.rel)));
            }
            if seen_files.contains(file.rel.as_str()) || seen_dirs.contains(file.rel.as_str()) {
                return Err(git_err("INVALID_PATH", format!("conflicting or duplicate path: {}", file.rel)));
            }
            seen_files.insert(file.rel.as_str());
            for (idx, _) in file.rel.match_indices('/') {
                let dir = &file.rel[..idx];
                if seen_files.contains(dir) {
                    return Err(git_err(
                        "INVALID_PATH",
                        format!("conflicting file/directory path: {dir} vs {}", file.rel),
                    ));
                }
                seen_dirs.insert(dir);
            }
        }
        Ok(())
    };

    match input.change_kind.as_str() {
        "replace" => {
            if let Some(ref files) = input.files {
                validate_files(files)?;
            }
            if !input.prefix.is_empty() && prefix_exists {
                editor
                    .remove(input.prefix.as_str())
                    .map_err(|e| git_err("IO_ERROR", format!("cannot clear {}: {e}", input.prefix)))?;
            }
            if let Some(ref files) = input.files {
                for file in files {
                    let blob_id = match (&file.file_path, &file.body_base64) {
                        (Some(path), _) => write_blob_from_file(repo, path)?,
                        (None, Some(b64)) => {
                            let bytes = decode_base64(b64)?;
                            repo.write_blob(bytes.as_slice())
                                .map_err(|e| git_err("IO_ERROR", format!("cannot write {}: {e}", file.rel)))?
                                .detach()
                        }
                        (None, None) => {
                            return Err(git_err(
                                "INVALID_PATH",
                                format!("file {} has neither filePath nor bodyBase64", file.rel),
                            ));
                        }
                    };
                    let kind = match file.mode.as_deref() {
                        Some("100755") => gix::object::tree::EntryKind::BlobExecutable,
                        _ => gix::object::tree::EntryKind::Blob,
                    };
                    let full_path = join_prefix(&input.prefix, &file.rel);
                    editor
                        .upsert(full_path.as_str(), kind, blob_id)
                        .map_err(|e| git_err("IO_ERROR", format!("cannot upsert {full_path}: {e}")))?;
                }
            }
        }
        "patch" => {
            if let Some(ref files) = input.files {
                validate_files(files)?;
            }
            if let Some(ref removes) = input.remove {
                for rel in removes {
                    if !is_safe_rel_path(rel) {
                        return Err(git_err("INVALID_PATH", format!("unsafe remove path: {rel}")));
                    }
                    let full_path = join_prefix(&input.prefix, rel);
                    editor
                        .remove(full_path.as_str())
                        .map_err(|e| git_err("IO_ERROR", format!("cannot remove {full_path}: {e}")))?;
                }
            }
            if let Some(ref files) = input.files {
                for file in files {
                    let blob_id = match (&file.file_path, &file.body_base64) {
                        (Some(path), _) => write_blob_from_file(repo, path)?,
                        (None, Some(b64)) => {
                            let bytes = decode_base64(b64)?;
                            repo.write_blob(bytes.as_slice())
                                .map_err(|e| git_err("IO_ERROR", format!("cannot write {}: {e}", file.rel)))?
                                .detach()
                        }
                        (None, None) => {
                            return Err(git_err(
                                "INVALID_PATH",
                                format!("file {} has neither filePath nor body", file.rel),
                            ));
                        }
                    };
                    let kind = match file.mode.as_deref() {
                        Some("100755") => gix::object::tree::EntryKind::BlobExecutable,
                        _ => gix::object::tree::EntryKind::Blob,
                    };
                    let full_path = join_prefix(&input.prefix, &file.rel);
                    editor
                        .upsert(full_path.as_str(), kind, blob_id)
                        .map_err(|e| git_err("IO_ERROR", format!("cannot upsert {full_path}: {e}")))?;
                }
            }
        }
        other => {
            return Err(git_err(
                "INVALID_PATH",
                format!("unknown change_kind: {other}"),
            ));
        }
    }

    let tree_id = editor
        .write()
        .map_err(|e| git_err("IO_ERROR", format!("cannot write tree: {e}")))?
        .detach();

    let commit_obj = gix::objs::Commit {
        tree: tree_id,
        parents: parent.into_iter().collect(),
        author: signature_of(&input.author)?,
        committer: signature_of(&input.committer)?,
        encoding: None,
        message: input.message.as_str().into(),
        extra_headers: Default::default(),
    };
    let commit_id = repo
        .write_object(&commit_obj)
        .map_err(|e| git_err("IO_ERROR", format!("cannot write commit object: {e}")))?
        .detach();

    Ok(NativePreparedCommit {
        commit: commit_id.to_string(),
        tree: tree_id.to_string(),
    })
}

fn classify_prepare_error(err: &(dyn std::error::Error + 'static)) -> &'static str {
    let mut chain = String::new();
    let mut cur: Option<&(dyn std::error::Error + 'static)> = Some(err);
    while let Some(e) = cur {
        if let Some(io_err) = e.downcast_ref::<io::Error>() {
            if matches!(
                io_err.kind(),
                io::ErrorKind::PermissionDenied
                    | io::ErrorKind::ReadOnlyFilesystem
                    | io::ErrorKind::StorageFull
            ) {
                return "IO_ERROR";
            }
        }
        let text = e.to_string();
        if !text.contains("reference=") {
            chain.push_str(&text);
            chain.push('\n');
        }
        cur = e.source();
    }
    let lower = chain.to_ascii_lowercase();
    if lower.contains("permission denied")
        || lower.contains("read-only")
        || lower.contains("no space left")
    {
        return "IO_ERROR";
    }
    if lower.contains("must not exist")
        || lower.contains("must exist")
        || lower.contains("does not exist")
        || lower.contains("already exists")
        || lower.contains("changed to")
        || lower.contains("out of date")
        || lower.contains("expected")
        || lower.contains("mismatch")
        || lower.contains("could not lock")
        || lower.contains("could not be acquired")
        || lower.contains("permanently locked")
        || lower.contains("cannot be created")
        || lower.contains("cannot create")
        || lower.contains("conflict")
        || lower.contains("directory")
    {
        return "CAS_CONFLICT";
    }
    "IO_ERROR"
}

fn cas_ref_sync(
    repo: &gix::Repository,
    ref_name: &str,
    new_commit: &str,
    expected_parent: Option<&str>,
) -> Result<()> {
    use gix::lock::acquire::Fail;
    use gix::refs::transaction::{PreviousValue, RefEdit};
    use gix::refs::{FullName, Target};

    if !ref_name.starts_with("refs/") {
        return Err(git_err("INVALID_REF", format!("invalid ref name {ref_name}")));
    }
    let full_name: FullName = ref_name
        .try_into()
        .map_err(|e| git_err("INVALID_REF", format!("invalid ref name {ref_name}: {e}")))?;
    let new_id = oid_of(new_commit).map_err(|e| git_err("INVALID_OID", e.reason))?;
    let (is_create, expected) = match expected_parent {
        Some(hex) => {
            let old_id = oid_of(hex).map_err(|e| git_err("INVALID_OID", e.reason))?;
            (false, PreviousValue::MustExistAndMatch(Target::Object(old_id)))
        }
        None => (true, PreviousValue::MustNotExist),
    };
    let meta = read_commit_meta(repo, new_id)?
        .ok_or_else(|| git_err("REPO_CORRUPT", format!("prepared commit {new_id} is missing")))?;

    let edit = RefEdit::update(full_name.clone(), new_id, expected, "");
    let prepared = repo
        .refs
        .transaction()
        .prepare(vec![edit], Fail::Immediately, Fail::Immediately)
        .map_err(|e| {
            git_err(classify_prepare_error(&e), format!("ref update refused for {ref_name}: {e}"))
        })?;
    if is_create
        && repo
            .try_find_reference(&full_name)
            .map_err(|e| git_err("IO_ERROR", format!("cannot check {ref_name}: {e}")))?
            .is_some()
    {
        drop(prepared);
        return Err(git_err("CAS_CONFLICT", format!("ref {ref_name} already exists")));
    }
    let mut time_buf = gix::date::parse::TimeBuf::default();
    let committer_ref = Some(meta.committer.to_ref(&mut time_buf));
    prepared
        .commit(committer_ref)
        .map_err(|e| git_err("IO_ERROR", format!("ref commit failed for {ref_name}: {e}")))?;
    Ok(())
}

// ---- NativeRepo handle & AsyncTasks ------------------------------------------------

#[napi]
pub struct NativeRepo {
    inner: RwLock<Option<Arc<gix::ThreadSafeRepository>>>,
}

impl NativeRepo {
    fn sync_repo(&self) -> Result<Arc<gix::ThreadSafeRepository>> {
        let guard = self
            .inner
            .read()
            .map_err(|_| git_err("IO_ERROR", "repo lock poisoned"))?;
        guard
            .as_ref()
            .cloned()
            .ok_or_else(|| git_err("IO_ERROR", "GitRepo has been closed"))
    }
}

pub struct OpenRepoTask {
    gitdir: String,
}

impl Task for OpenRepoTask {
    type Output = Arc<gix::ThreadSafeRepository>;
    type JsValue = NativeRepo;

    fn compute(&mut self) -> Result<Self::Output> {
        let git_path = Path::new(&self.gitdir);
        let meta = fs::metadata(git_path)
            .map_err(|e| git_err("IO_ERROR", format!("cannot stat {}: {e}", self.gitdir)))?;
        if !meta.is_dir() {
            return Err(git_err("IO_ERROR", format!("{} is not a directory", self.gitdir)));
        }
        if !git_path.join("HEAD").exists() {
            return Err(git_err(
                "IO_ERROR",
                format!("{} is not a valid git repository (missing HEAD)", self.gitdir),
            ));
        }
        if fs::symlink_metadata(git_path.join("commondir")).is_ok() {
            return Err(git_err(
                "IO_ERROR",
                format!("split commondir repository is not supported: {}", self.gitdir),
            ));
        }
        let repo = gix::open_opts(
            git_path,
            gix::open::Options::isolated().open_path_as_is(true),
        )
        .map_err(|e| git_err("IO_ERROR", format!("gitoxide cannot open {}: {e}", self.gitdir)))?;
        Ok(Arc::new(repo.into_sync()))
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(NativeRepo {
            inner: RwLock::new(Some(output)),
        })
    }
}

#[napi]
pub fn open_repo(gitdir: String) -> AsyncTask<OpenRepoTask> {
    AsyncTask::new(OpenRepoTask { gitdir })
}

pub struct ResolveHeadTask {
    repo: Arc<gix::ThreadSafeRepository>,
}

impl Task for ResolveHeadTask {
    type Output = NativeHeadInfo;
    type JsValue = NativeHeadInfo;

    fn compute(&mut self) -> Result<Self::Output> {
        resolve_head_sync(&self.repo.to_thread_local())
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

pub struct ListTreeTask {
    repo: Arc<gix::ThreadSafeRepository>,
    commit_oid: String,
    prefix: String,
    with_size: bool,
}

impl Task for ListTreeTask {
    type Output = Option<Vec<NativeTreeEntry>>;
    type JsValue = Option<Vec<NativeTreeEntry>>;

    fn compute(&mut self) -> Result<Self::Output> {
        let local = self.repo.to_thread_local();
        let cid = oid_of(&self.commit_oid).map_err(|e| git_err("INVALID_OID", e.reason))?;
        if !self.prefix.is_empty() && !is_safe_rel_path(&self.prefix) {
            return Err(git_err("INVALID_PATH", format!("invalid prefix: {}", self.prefix)));
        }
        let Some(tree_id) = subtree_oid(&local, cid, &self.prefix)? else {
            return Ok(None);
        };
        let mut out = Vec::new();
        collect_tree_entries(&local, tree_id, "", self.with_size, None, &mut out)?;
        Ok(Some(out))
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

pub struct WalkHistoryTask {
    repo: Arc<gix::ThreadSafeRepository>,
    from_commit: String,
    prefix: String,
    limit: usize,
    max_walk: usize,
}

impl Task for WalkHistoryTask {
    type Output = Vec<NativeHistoryEntry>;
    type JsValue = Vec<NativeHistoryEntry>;

    fn compute(&mut self) -> Result<Self::Output> {
        walk_history_sync(
            &self.repo.to_thread_local(),
            &self.from_commit,
            &self.prefix,
            self.limit,
            self.max_walk,
        )
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

pub struct ExtractTreeTask {
    repo: Arc<gix::ThreadSafeRepository>,
    commit_oid: String,
    prefix: String,
    dest_dir: String,
    only_paths: Option<Vec<String>>,
}

impl Task for ExtractTreeTask {
    type Output = NativeExtractResult;
    type JsValue = NativeExtractResult;

    fn compute(&mut self) -> Result<Self::Output> {
        extract_tree_sync(
            &self.repo.to_thread_local(),
            &self.commit_oid,
            &self.prefix,
            &self.dest_dir,
            self.only_paths.as_deref(),
        )
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

pub struct PrepareCommitTask {
    repo: Arc<gix::ThreadSafeRepository>,
    input: OwnedRepoCommitInput,
}

impl Task for PrepareCommitTask {
    type Output = NativePreparedCommit;
    type JsValue = NativePreparedCommit;

    fn compute(&mut self) -> Result<Self::Output> {
        prepare_commit_sync(&self.repo.to_thread_local(), &self.input)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

pub struct CasRefTask {
    repo: Arc<gix::ThreadSafeRepository>,
    ref_name: String,
    new_commit: String,
    expected_parent: Option<String>,
}

impl Task for CasRefTask {
    type Output = ();
    type JsValue = ();

    fn compute(&mut self) -> Result<Self::Output> {
        cas_ref_sync(
            &self.repo.to_thread_local(),
            &self.ref_name,
            &self.new_commit,
            self.expected_parent.as_deref(),
        )
    }

    fn resolve(&mut self, _env: Env, _output: Self::Output) -> Result<Self::JsValue> {
        Ok(())
    }
}

#[napi]
impl NativeRepo {
    #[napi]
    pub fn resolve_head(&self) -> Result<AsyncTask<ResolveHeadTask>> {
        Ok(AsyncTask::new(ResolveHeadTask {
            repo: self.sync_repo()?,
        }))
    }

    #[napi]
    pub fn list_tree(
        &self,
        commit_oid: String,
        prefix: String,
        with_size: bool,
    ) -> Result<AsyncTask<ListTreeTask>> {
        Ok(AsyncTask::new(ListTreeTask {
            repo: self.sync_repo()?,
            commit_oid,
            prefix,
            with_size,
        }))
    }

    #[napi]
    pub fn walk_history(
        &self,
        from_commit: String,
        prefix: String,
        limit: f64,
        max_walk: f64,
    ) -> Result<AsyncTask<WalkHistoryTask>> {
        let to_bound = |v: f64| -> usize {
            if !v.is_finite() || v <= 0.0 {
                0
            } else if v >= (usize::MAX as f64) {
                usize::MAX
            } else {
                v.floor() as usize
            }
        };
        Ok(AsyncTask::new(WalkHistoryTask {
            repo: self.sync_repo()?,
            from_commit,
            prefix,
            limit: to_bound(limit),
            max_walk: to_bound(max_walk),
        }))
    }

    #[napi]
    pub fn extract_tree(
        &self,
        commit_oid: String,
        prefix: String,
        dest_dir: String,
        only_paths: Option<Vec<String>>,
    ) -> Result<AsyncTask<ExtractTreeTask>> {
        Ok(AsyncTask::new(ExtractTreeTask {
            repo: self.sync_repo()?,
            commit_oid,
            prefix,
            dest_dir,
            only_paths,
        }))
    }

    #[napi]
    pub fn prepare_commit(&self, input: RepoCommitInput) -> Result<AsyncTask<PrepareCommitTask>> {
        Ok(AsyncTask::new(PrepareCommitTask {
            repo: self.sync_repo()?,
            input: OwnedRepoCommitInput::from(input),
        }))
    }

    #[napi]
    pub fn cas_ref(
        &self,
        ref_name: String,
        new_commit: String,
        expected_parent: Option<String>,
    ) -> Result<AsyncTask<CasRefTask>> {
        Ok(AsyncTask::new(CasRefTask {
            repo: self.sync_repo()?,
            ref_name,
            new_commit,
            expected_parent,
        }))
    }

    #[napi]
    pub fn close(&self) -> Result<()> {
        if let Ok(mut guard) = self.inner.write() {
            *guard = None;
        }
        Ok(())
    }
}

// ---- Legacy AgentStateEngine exports (kept during transition) ----------------------

#[napi(object)]
pub struct FileEntry {
    pub rel: String,
    pub body_base64: String,
}

#[napi(object)]
pub struct CommitInput {
    pub gitdir: String,
    pub ref_name: String,
    pub parent: Option<String>,
    pub rel: String,
    pub files: Option<Vec<FileEntry>>,
    pub message: String,
    pub author: IdentityInput,
    pub committer: IdentityInput,
}

struct OwnedFileEntry {
    rel: String,
    body_base64: String,
}

struct OwnedCommitInput {
    gitdir: String,
    ref_name: String,
    parent: Option<String>,
    rel: String,
    files: Option<Vec<OwnedFileEntry>>,
    message: String,
    author: IdentityInput,
    committer: IdentityInput,
}

impl From<CommitInput> for OwnedCommitInput {
    fn from(input: CommitInput) -> Self {
        Self {
            gitdir: input.gitdir,
            ref_name: input.ref_name,
            parent: input.parent,
            rel: input.rel,
            files: input.files.map(|fs| {
                fs.into_iter()
                    .map(|f| OwnedFileEntry {
                        rel: f.rel,
                        body_base64: f.body_base64,
                    })
                    .collect()
            }),
            message: input.message,
            author: input.author,
            committer: input.committer,
        }
    }
}

fn commit_sync(input: &OwnedCommitInput) -> Result<String> {
    let repo = gix::open(&input.gitdir)
        .map_err(|e| refuse(format!("gitoxide cannot open {}: {e}", input.gitdir)))?;
    let parent = match input.parent.as_deref() {
        Some(hex) if !hex.is_empty() => Some(oid_of(hex)?),
        _ => None,
    };
    let foundation: gix::hash::ObjectId = match parent {
        Some(id) => repo
            .find_commit(id)
            .map_err(|e| {
                refuse(format!(
                    "parent {} is not in the repository: {e}",
                    input.parent.as_deref().unwrap_or("")
                ))
            })?
            .tree_id()
            .map_err(|e| refuse(format!("parent has no tree: {e}")))?
            .detach(),
        None => gix::hash::ObjectId::empty_tree(repo.object_hash()),
    };

    let mut editor = repo
        .edit_tree(foundation)
        .map_err(|e| refuse(format!("gitoxide cannot edit the parent's tree: {e}")))?;
    match &input.files {
        None => {
            if parent.is_some() {
                editor
                    .remove(input.rel.as_str())
                    .map_err(|e| refuse(format!("cannot remove {}: {e}", input.rel)))?;
            }
        }
        Some(files) => {
            if parent.is_some() {
                editor
                    .remove(input.rel.as_str())
                    .map_err(|e| refuse(format!("cannot replace {}: {e}", input.rel)))?;
            }
            for file in files {
                let body = decode_base64(&file.body_base64)
                    .map_err(|e| refuse(format!("cannot decode {}: {}", file.rel, e.reason)))?;
                let blob = repo
                    .write_blob(body.as_slice())
                    .map_err(|e| refuse(format!("cannot write {}: {e}", file.rel)))?;
                let path = format!("{}/{}", input.rel, file.rel);
                editor
                    .upsert(path.as_str(), gix::object::tree::EntryKind::Blob, blob.detach())
                    .map_err(|e| refuse(format!("cannot add {}: {e}", file.rel)))?;
            }
        }
    }
    let tree = editor
        .write()
        .map_err(|e| refuse(format!("cannot write the tree: {e}")))?;

    let committer = signature_of(&input.committer)?;
    let author = signature_of(&input.author)?;
    let commit_obj = gix::objs::Commit {
        tree: tree.detach(),
        parents: parent.into_iter().collect(),
        author,
        committer,
        encoding: None,
        message: input.message.as_str().into(),
        extra_headers: Default::default(),
    };
    let id = repo
        .write_object(&commit_obj)
        .map_err(|e| refuse(format!("gitoxide refused the write: {e}")))?
        .detach();
    cas_ref_sync(&repo, &input.ref_name, &id.to_string(), input.parent.as_deref())
        .map_err(|e| refuse(format!("gitoxide refused the write: {}", e.reason)))?;
    Ok(id.to_string())
}

pub struct CommitTask {
    input: OwnedCommitInput,
}

impl Task for CommitTask {
    type Output = String;
    type JsValue = String;

    fn compute(&mut self) -> Result<Self::Output> {
        commit_sync(&self.input)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

#[napi]
pub fn commit(input: CommitInput) -> AsyncTask<CommitTask> {
    AsyncTask::new(CommitTask {
        input: OwnedCommitInput::from(input),
    })
}

fn read_objects_sync(gitdir: &str, oids: &[String]) -> Result<Vec<Option<Vec<u8>>>> {
    let repo = gix::open(gitdir)
        .map_err(|e| refuse(format!("gitoxide cannot open {gitdir}: {e}")))?;
    let mut out = Vec::with_capacity(oids.len());
    for hex in oids {
        let id = oid_of(hex)?;
        match repo.try_find_object(id) {
            Ok(Some(mut object)) => out.push(Some(std::mem::take(&mut object.data))),
            Ok(None) => out.push(None),
            Err(e) => return Err(refuse(format!("gitoxide cannot read object {hex}: {e}"))),
        }
    }
    Ok(out)
}

pub struct ReadObjectsTask {
    gitdir: String,
    oids: Vec<String>,
}

impl Task for ReadObjectsTask {
    type Output = Vec<Option<Vec<u8>>>;
    type JsValue = Vec<Option<Buffer>>;

    fn compute(&mut self) -> Result<Self::Output> {
        read_objects_sync(&self.gitdir, &self.oids)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output.into_iter().map(|opt| opt.map(Buffer::from)).collect())
    }
}

#[napi]
pub fn read_objects(gitdir: String, oids: Vec<String>) -> AsyncTask<ReadObjectsTask> {
    AsyncTask::new(ReadObjectsTask { gitdir, oids })
}

/// Who the native half runs as, for the engine's log line.
#[napi]
pub fn engine_version() -> String {
    format!("gitoxide {}", env!("GIX_VERSION"))
}
