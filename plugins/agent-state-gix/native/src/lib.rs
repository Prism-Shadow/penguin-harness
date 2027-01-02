//! In-process bare-repository operations on gitoxide, executed off the JS event loop via libuv
//! `AsyncTask` workers.
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Component, Path};
use std::sync::{Arc, RwLock};

use gix::bstr::ByteSlice as _;
use gix::objs::Write as _;
use gix::prelude::FindExt as _;
use napi::bindgen_prelude::{AsyncTask, ToNapiValue, TypeName, Uint8Array};
use napi::{Env, Error, Result, Status, Task};
use napi_derive::napi;

/// Structured error encoded for TypeScript `GitError` decoding.
fn git_err(code: &str, message: impl std::fmt::Display) -> Error {
    Error::new(Status::GenericFailure, format!("GIT_ERROR:{code}:{message}"))
}

fn oid_of(hex: &str) -> Result<gix::hash::ObjectId> {
    gix::hash::ObjectId::from_hex(hex.as_bytes())
        .map_err(|e| git_err("INVALID_OID", format!("not a full hex object id: {hex} ({e})")))
}

fn validate_ref_name(ref_name: &str) -> Result<gix::refs::FullName> {
    if !ref_name.starts_with("refs/") {
        return Err(git_err("INVALID_REF", format!("invalid ref name {ref_name}")));
    }
    gix::refs::FullName::try_from(ref_name)
        .map_err(|e| git_err("INVALID_REF", format!("invalid ref name {ref_name}: {e}")))
}

fn is_valid_rel_path(rel: &str, for_local_fs: bool) -> bool {
    if rel.is_empty() || rel.contains('\0') || rel.contains('\\') {
        return false;
    }
    let opts = gix::validate::path::component::Options {
        protect_windows: for_local_fs && cfg!(windows),
        protect_hfs: for_local_fs && cfg!(target_os = "macos"),
        protect_ntfs: for_local_fs && cfg!(windows),
    };
    if !rel
        .split('/')
        .all(|seg| gix::validate::path::component(seg.as_bytes().as_bstr(), None, opts).is_ok())
    {
        return false;
    }
    if for_local_fs
        && !Path::new(rel)
            .components()
            .all(|c| matches!(c, Component::Normal(_)))
    {
        return false;
    }
    true
}

/// Exact-length reader that fails *inside* `Read::read` if the source file shrinks before
/// `remaining` bytes are read, preventing `gix_odb::loose::write_stream` from finalizing a
/// truncated loose object on early EOF while keeping real I/O errors distinct from `SOURCE_CHANGED`.
struct ExactRead<'a, R> {
    inner: &'a mut R,
    remaining: u64,
    shrank: bool,
}

impl<R: Read> Read for ExactRead<'_, R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.remaining == 0 {
            return Ok(0);
        }
        let cap = (buf.len() as u64).min(self.remaining) as usize;
        let n = self.inner.read(&mut buf[..cap])?;
        if n == 0 {
            self.shrank = true;
            return Err(io::Error::new(
                io::ErrorKind::UnexpectedEof,
                "source file shrank during read",
            ));
        }
        self.remaining -= n as u64;
        Ok(n)
    }
}

fn write_blob_from_file(repo: &gix::Repository, path: &str) -> Result<gix::hash::ObjectId> {
    let lmeta = fs::symlink_metadata(path)
        .map_err(|e| git_err("IO_ERROR", format!("cannot stat {path}: {e}")))?;
    if !lmeta.file_type().is_file() {
        return Err(git_err("IO_ERROR", format!("{path} is not a regular file")));
    }
    let mut file = File::open(path)
        .map_err(|e| git_err("IO_ERROR", format!("cannot open {path}: {e}")))?;
    let meta_before = file
        .metadata()
        .map_err(|e| git_err("IO_ERROR", format!("cannot stat {path}: {e}")))?;
    if !meta_before.file_type().is_file() {
        return Err(git_err("IO_ERROR", format!("{path} is not a regular file")));
    }
    let expected = meta_before.len();
    let mtime_before = meta_before.modified().ok();

    let mut reader = ExactRead {
        inner: &mut file,
        remaining: expected,
        shrank: false,
    };
    let oid = repo
        .objects
        .write_stream(gix::objs::Kind::Blob, expected, &mut reader)
        .map_err(|e| {
            let msg = e.to_string();
            if reader.shrank {
                git_err("SOURCE_CHANGED", format!("{path} shrank during read: {msg}"))
            } else {
                git_err("IO_ERROR", format!("cannot write blob from {path}: {msg}"))
            }
        })?;
    if reader.remaining != 0 {
        return Err(git_err("SOURCE_CHANGED", format!("{path} shrank during read")));
    }
    let mut extra = [0u8; 1];
    match file.read(&mut extra) {
        Ok(0) => {}
        Ok(_) => return Err(git_err("SOURCE_CHANGED", format!("{path} grew during read"))),
        Err(e) => return Err(git_err("IO_ERROR", format!("cannot verify EOF of {path}: {e}"))),
    }

    let meta_after = file
        .metadata()
        .map_err(|e| git_err("SOURCE_CHANGED", format!("{path} stat failed after read: {e}")))?;
    let path_after = fs::symlink_metadata(path)
        .map_err(|e| git_err("SOURCE_CHANGED", format!("{path} changed during read: {e}")))?;
    let unchanged = meta_after.len() == expected
        && meta_after.modified().ok() == mtime_before
        && path_after.file_type().is_file()
        && path_after.len() == expected
        && path_after.modified().ok() == mtime_before;
    if !unchanged {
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
        .find_commit(commit_id)
        .map_err(|e| git_err("REPO_CORRUPT", format!("cannot read commit {commit_id}: {e}")))?;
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

enum TreeLookup {
    Tree(gix::hash::ObjectId),
    NonTree { segment: String, at_terminal: bool },
    Missing,
}

/// Fallible `/`-segment tree lookup that decodes every traversed tree object so corrupt
/// intermediate or target trees surface as `REPO_CORRUPT` instead of silent `None`, and logical
/// Git paths never pass through host `std::path::Path::components()`.
fn lookup_tree_segments(
    repo: &gix::Repository,
    root_tree_id: gix::hash::ObjectId,
    prefix: &str,
) -> Result<TreeLookup> {
    let mut cur_id = root_tree_id;
    let mut tree = repo
        .find_tree(cur_id)
        .map_err(|e| git_err("REPO_CORRUPT", format!("tree {cur_id} missing or invalid: {e}")))?;
    let mut decoded = tree
        .decode()
        .map_err(|e| git_err("REPO_CORRUPT", format!("tree {cur_id} malformed: {e}")))?;
    if prefix.is_empty() {
        return Ok(TreeLookup::Tree(cur_id));
    }
    let segs: Vec<&str> = prefix.split('/').collect();
    for (idx, seg) in segs.iter().enumerate() {
        let Some(entry) = decoded.entries.iter().find(|e| e.filename == seg.as_bytes()) else {
            return Ok(TreeLookup::Missing);
        };
        if !entry.mode.is_tree() {
            return Ok(TreeLookup::NonTree {
                segment: (*seg).to_string(),
                at_terminal: idx + 1 == segs.len(),
            });
        }
        cur_id = entry.oid.into();
        tree = repo
            .find_tree(cur_id)
            .map_err(|e| git_err("REPO_CORRUPT", format!("tree {cur_id} missing or invalid: {e}")))?;
        decoded = tree
            .decode()
            .map_err(|e| git_err("REPO_CORRUPT", format!("tree {cur_id} malformed: {e}")))?;
    }
    Ok(TreeLookup::Tree(cur_id))
}

fn subtree_oid_from_tree(
    repo: &gix::Repository,
    root_tree_id: gix::hash::ObjectId,
    prefix: &str,
) -> Result<Option<gix::hash::ObjectId>> {
    match lookup_tree_segments(repo, root_tree_id, prefix)? {
        TreeLookup::Tree(id) => Ok(Some(id)),
        TreeLookup::NonTree { .. } | TreeLookup::Missing => Ok(None),
    }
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

#[allow(clippy::too_many_arguments)]
fn collect_tree_entries(
    repo: &gix::Repository,
    tree_id: gix::hash::ObjectId,
    base: &str,
    with_size: bool,
    only_set: Option<&HashSet<&str>>,
    only_prefixes: Option<&HashSet<String>>,
    visiting: &mut HashSet<gix::hash::ObjectId>,
    out: &mut Vec<NativeTreeEntry>,
) -> Result<()> {
    if !visiting.insert(tree_id) {
        return Err(git_err("REPO_CORRUPT", format!("cyclic tree object {tree_id}")));
    }
    let tree = repo
        .find_tree(tree_id)
        .map_err(|e| git_err("REPO_CORRUPT", format!("tree {tree_id} missing: {e}")))?;
    let decoded = tree
        .decode()
        .map_err(|e| git_err("REPO_CORRUPT", format!("tree {tree_id} malformed: {e}")))?;
    let path_opts = gix::validate::path::component::Options {
        protect_windows: false,
        protect_hfs: false,
        protect_ntfs: false,
    };

    for entry in decoded.entries {
        let kind = entry.mode.kind();
        if !matches!(
            kind,
            gix::object::tree::EntryKind::Tree
                | gix::object::tree::EntryKind::Blob
                | gix::object::tree::EntryKind::BlobExecutable
        ) {
            continue;
        }
        let Ok(name) = std::str::from_utf8(entry.filename.as_ref()) else {
            if only_set.is_some() {
                continue;
            }
            return Err(git_err("INVALID_PATH", format!("non-UTF-8 entry name in tree {tree_id}")));
        };
        if name.contains('\0')
            || gix::validate::path::component(entry.filename, None, path_opts).is_err()
        {
            if only_set.is_some() {
                continue;
            }
            return Err(git_err(
                "INVALID_PATH",
                format!("malformed tree entry name {name:?} in tree {tree_id}"),
            ));
        }
        let rel =
            gix::path::join_bstr_unix_pathsep(base.as_bytes().as_bstr(), name.as_bytes().as_bstr())
                .to_string();
        let oid = entry.oid.to_owned();
        if kind == gix::object::tree::EntryKind::Tree {
            if only_prefixes.is_some_and(|p| !p.contains(rel.as_str())) {
                continue;
            }
            collect_tree_entries(repo, oid, &rel, with_size, only_set, only_prefixes, visiting, out)?;
            continue;
        }
        if only_set.is_some_and(|set| !set.contains(rel.as_str())) {
            continue;
        }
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
        out.push(NativeTreeEntry {
            rel,
            oid: oid.to_string(),
            mode: if kind == gix::object::tree::EntryKind::BlobExecutable {
                "100755".to_string()
            } else {
                "100644".to_string()
            },
            size,
        });
    }
    visiting.remove(&tree_id);
    Ok(())
}

fn ancestor_prefixes(paths: &HashSet<&str>) -> HashSet<String> {
    let mut prefixes = HashSet::new();
    for p in paths {
        for (idx, _) in p.match_indices('/') {
            prefixes.insert(p[..idx].to_string());
        }
    }
    prefixes
}

#[napi(object)]
pub struct NativeHeadInfo {
    pub ref_name: String,
    pub commit: Option<String>,
}

fn resolve_head_sync(repo: &gix::Repository) -> Result<NativeHeadInfo> {
    let gitdir = repo.git_dir();
    let fresh = gix::open_opts(gitdir, gix::open::Options::isolated().open_path_as_is(true))
        .map_err(|e| git_err("IO_ERROR", format!("cannot refresh repo {}: {e}", gitdir.display())))?;

    let head = fresh
        .find_reference("HEAD")
        .map_err(|e| git_err("INVALID_REF", format!("cannot read HEAD in {}: {e}", gitdir.display())))?;
    let mut ref_name = match head.target() {
        gix::refs::TargetRef::Symbolic(sym) => std::str::from_utf8(sym.as_bstr().as_ref())
            .map_err(|_| git_err("INVALID_REF", "HEAD targets a non-UTF-8 symbolic ref"))?
            .to_string(),
        gix::refs::TargetRef::Object(_) => {
            return Err(git_err(
                "INVALID_REF",
                format!("{} has a detached HEAD", gitdir.display()),
            ));
        }
    };

    for _ in 0..8 {
        let full_name = validate_ref_name(&ref_name)?;
        let Some(r) = fresh
            .try_find_reference(&full_name)
            .map_err(|e| git_err("INVALID_REF", format!("cannot resolve {ref_name}: {e}")))?
        else {
            return Ok(NativeHeadInfo {
                ref_name,
                commit: None,
            });
        };
        match r.target() {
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
    let start_id = oid_of(from_commit)?;
    if !prefix.is_empty() && !is_valid_rel_path(prefix, false) {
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
        let parent = (!shallow_set.contains(&curr_oid))
            .then_some(curr_meta.first_parent)
            .flatten();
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
                        git_err("REPO_CORRUPT", format!("parent commit {p} of {curr_oid} is missing"))
                    })?;
                let parent_sub = subtree_oid_from_tree(repo, parent_meta.tree_id, prefix).map_err(|e| {
                    git_err("REPO_CORRUPT", format!("parent tree of {p} is invalid: {}", e.reason))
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

fn classify_extract_io(err: &io::Error, rel: &str, action: &str) -> Error {
    match err.kind() {
        io::ErrorKind::AlreadyExists => {
            git_err("INVALID_PATH", format!("path or case collision at {rel}"))
        }
        io::ErrorKind::InvalidFilename => {
            git_err("INVALID_PATH", format!("path too long or invalid at {rel}: {err}"))
        }
        _ => git_err("IO_ERROR", format!("cannot {action} {rel}: {err}")),
    }
}

fn extract_tree_sync(
    repo: &gix::Repository,
    commit_oid: &str,
    prefix: &str,
    dest_dir: &str,
    only_paths: Option<&[String]>,
) -> Result<NativeExtractResult> {
    let commit_id = oid_of(commit_oid)?;
    if !prefix.is_empty() && !is_valid_rel_path(prefix, false) {
        return Err(git_err("INVALID_PATH", format!("unsafe prefix: {prefix}")));
    }
    let only_set: Option<HashSet<&str>> = match only_paths {
        Some(paths) => {
            let mut set = HashSet::with_capacity(paths.len());
            for p in paths {
                if !is_valid_rel_path(p, false) {
                    return Err(git_err("INVALID_PATH", format!("unsafe onlyPaths entry: {p}")));
                }
                set.insert(p.as_str());
            }
            Some(set)
        }
        None => None,
    };

    let dest = Path::new(dest_dir).components().as_path();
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
    let only_prefixes = only_set.as_ref().map(ancestor_prefixes);
    let mut entries = Vec::new();
    collect_tree_entries(
        repo,
        tree_id,
        "",
        false,
        only_set.as_ref(),
        only_prefixes.as_ref(),
        &mut HashSet::new(),
        &mut entries,
    )?;
    for entry in &entries {
        if !is_valid_rel_path(&entry.rel, true) {
            return Err(git_err(
                "INVALID_PATH",
                format!("unsafe or unextractable tree entry path: {}", entry.rel),
            ));
        }
    }

    let mut created_dirs: HashSet<String> = HashSet::new();
    let mut files = Vec::with_capacity(entries.len());
    let mut total_bytes: u64 = 0;
    let mut blob_buf: Vec<u8> = Vec::new();

    for entry in entries {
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
            git_err("IO_ERROR", format!("blob {blob_id} exceeds addressable memory"))
        })?;
        blob_buf.clear();
        let obj = repo
            .objects
            .find(&blob_id, &mut blob_buf)
            .map_err(|e| git_err("REPO_CORRUPT", format!("blob {blob_id} missing or corrupt: {e}")))?;
        if obj.kind != gix::objs::Kind::Blob || obj.data.len() != expected_size {
            return Err(git_err("REPO_CORRUPT", format!("blob {blob_id} size or kind mismatch")));
        }

        let parts: Vec<&str> = entry.rel.split('/').collect();
        let mut cur_path = dest.to_path_buf();
        let mut rel_dir = String::new();
        for seg in &parts[..parts.len().saturating_sub(1)] {
            if !rel_dir.is_empty() {
                rel_dir.push('/');
            }
            rel_dir.push_str(seg);
            cur_path.push(seg);
            if created_dirs.insert(rel_dir.clone()) {
                fs::create_dir(&cur_path)
                    .map_err(|e| classify_extract_io(&e, &rel_dir, "create dir"))?;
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
        let mut f = open_opts
            .open(&target)
            .map_err(|e| classify_extract_io(&e, &entry.rel, "create"))?;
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
    pub when_seconds: f64,
    pub when_offset_minutes: f64,
}

#[napi(object)]
pub struct RepoCommitFileInput {
    pub rel: String,
    pub file_path: Option<String>,
    pub body: Option<Uint8Array>,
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
    body: Option<Vec<u8>>,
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
                        body: f.body.map(|b| b.to_vec()),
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

fn signature_of(identity: &IdentityInput) -> gix::actor::Signature {
    gix::actor::Signature {
        name: sanitize_ident_field(&identity.name).into(),
        email: sanitize_ident_field(&identity.email).into(),
        time: gix::date::Time::new(
            identity.when_seconds as i64,
            (identity.when_offset_minutes as i32) * 60,
        ),
    }
}

fn check_prefix_ancestors(
    repo: &gix::Repository,
    root_tree_id: gix::hash::ObjectId,
    prefix: &str,
    removing_only: bool,
    allow_replace_terminal_file: bool,
) -> Result<bool> {
    if prefix.is_empty() {
        return Ok(true);
    }
    match lookup_tree_segments(repo, root_tree_id, prefix)? {
        TreeLookup::Tree(_) => Ok(true),
        TreeLookup::Missing => Ok(false),
        TreeLookup::NonTree { segment, at_terminal } => {
            if at_terminal && allow_replace_terminal_file {
                Ok(true)
            } else if removing_only {
                Ok(false)
            } else {
                Err(git_err(
                    "INVALID_PATH",
                    format!("prefix {prefix} conflicts with existing file {segment}"),
                ))
            }
        }
    }
}

fn validate_files(files: &[OwnedRepoCommitFile]) -> Result<()> {
    let mut seen_files: HashSet<&str> = HashSet::new();
    let mut seen_dirs: HashSet<&str> = HashSet::new();
    for file in files {
        if !is_valid_rel_path(&file.rel, false) {
            return Err(git_err("INVALID_PATH", format!("unsafe path: {}", file.rel)));
        }
        if seen_files.contains(file.rel.as_str()) || seen_dirs.contains(file.rel.as_str()) {
            return Err(git_err(
                "INVALID_PATH",
                format!("conflicting or duplicate path: {}", file.rel),
            ));
        }
        seen_files.insert(file.rel.as_str());
        for (idx, _) in file.rel.match_indices('/') {
            let dir = &file.rel[..idx];
            if seen_files.contains(dir) {
                return Err(git_err(
                    "INVALID_PATH",
                    format!("conflicting file/directory path: {dir}"),
                ));
            }
            seen_dirs.insert(dir);
        }
    }
    Ok(())
}

fn prepare_commit_sync(
    repo: &gix::Repository,
    input: &OwnedRepoCommitInput,
) -> Result<NativePreparedCommit> {
    if let Some(ref ref_name) = input.ref_name {
        validate_ref_name(ref_name)?;
    }
    if !input.prefix.is_empty() && !is_valid_rel_path(&input.prefix, false) {
        return Err(git_err("INVALID_PATH", format!("unsafe prefix: {}", input.prefix)));
    }

    let (parent, parent_tree) = match input.parent.as_deref() {
        Some(hex) => {
            let pid = oid_of(hex)?;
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
        && input.files.as_ref().is_none_or(|f| f.is_empty());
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

    if let Some(ref files) = input.files {
        validate_files(files)?;
    }

    match input.change_kind.as_str() {
        "replace" => {
            if !input.prefix.is_empty() && prefix_exists {
                editor
                    .remove(input.prefix.as_str())
                    .map_err(|e| git_err("IO_ERROR", format!("cannot clear {}: {e}", input.prefix)))?;
            }
        }
        "patch" => {
            if let Some(ref removes) = input.remove {
                for rel in removes {
                    if !is_valid_rel_path(rel, false) {
                        return Err(git_err("INVALID_PATH", format!("unsafe remove path: {rel}")));
                    }
                    let full_path = gix::path::join_bstr_unix_pathsep(
                        input.prefix.as_bytes().as_bstr(),
                        rel.as_bytes().as_bstr(),
                    )
                    .to_string();
                    editor
                        .remove(full_path.as_str())
                        .map_err(|e| git_err("IO_ERROR", format!("cannot remove {full_path}: {e}")))?;
                }
            }
        }
        other => {
            return Err(git_err("INVALID_PATH", format!("unknown change_kind: {other}")));
        }
    }

    if let Some(ref files) = input.files {
        for file in files {
            let blob_id = match (&file.file_path, &file.body) {
                (Some(path), _) => write_blob_from_file(repo, path)?,
                (None, Some(bytes)) => repo
                    .write_blob(bytes.as_slice())
                    .map_err(|e| git_err("IO_ERROR", format!("cannot write {}: {e}", file.rel)))?
                    .detach(),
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
            let full_path = gix::path::join_bstr_unix_pathsep(
                input.prefix.as_bytes().as_bstr(),
                file.rel.as_bytes().as_bstr(),
            )
            .to_string();
            editor
                .upsert(full_path.as_str(), kind, blob_id)
                .map_err(|e| git_err("IO_ERROR", format!("cannot upsert {full_path}: {e}")))?;
        }
    }

    let tree_id = editor
        .write()
        .map_err(|e| git_err("IO_ERROR", format!("cannot write tree: {e}")))?
        .detach();

    let commit_obj = gix::objs::Commit {
        tree: tree_id,
        parents: parent.into_iter().collect(),
        author: signature_of(&input.author),
        committer: signature_of(&input.committer),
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

fn cas_ref_sync(
    repo: &gix::Repository,
    ref_name: &str,
    new_commit: &str,
    expected_parent: Option<&str>,
) -> Result<()> {
    use gix::lock::acquire::Fail;
    use gix::refs::transaction::{PreviousValue, RefEdit};
    use gix::refs::Target;

    let full_name = validate_ref_name(ref_name)?;
    let new_id = oid_of(new_commit)?;
    let (is_create, expected) = match expected_parent {
        Some(hex) => (false, PreviousValue::MustExistAndMatch(Target::Object(oid_of(hex)?))),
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
            let code = if !e.is_permission_denied()
                && !e.is_resource_exhausted()
                && (e.is_conflict() || e.is_not_found() || e.is_retryable())
            {
                "CAS_CONFLICT"
            } else {
                "IO_ERROR"
            };
            git_err(code, format!("ref update refused for {ref_name}: {e}"))
        })?;
    let mut time_buf = gix::date::parse::TimeBuf::default();
    let committed = prepared
        .commit(Some(meta.committer.to_ref(&mut time_buf)))
        .map_err(|e| git_err("IO_ERROR", format!("ref commit failed for {ref_name}: {e}")))?;
    // `gix-ref` treats `MustNotExist` when the locked ref already equals `new_id` as a no-op and
    // rewrites `expected` to `MustExistAndMatch(actual)` while holding the lock. Inspecting the
    // committed edit avoids any racy post-lock re-read and preserves strict create CAS semantics.
    if is_create && committed.first().and_then(|e| e.change.previous_value()).is_some() {
        return Err(git_err("CAS_CONFLICT", format!("ref {ref_name} already exists")));
    }
    Ok(())
}

// ---- NativeRepo handle & AsyncTask bridge ------------------------------------------

pub struct BlockingTask<T> {
    work: Option<Box<dyn FnOnce() -> Result<T> + Send>>,
}

impl<T: ToNapiValue + TypeName + Send + 'static> Task for BlockingTask<T> {
    type Output = T;
    type JsValue = T;

    fn compute(&mut self) -> Result<Self::Output> {
        (self.work.take().expect("task runs once"))()
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

fn spawn_task<T: ToNapiValue + TypeName + Send + 'static>(
    work: impl FnOnce() -> Result<T> + Send + 'static,
) -> AsyncTask<BlockingTask<T>> {
    AsyncTask::new(BlockingTask {
        work: Some(Box::new(work)),
    })
}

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

#[napi]
pub fn open_repo(gitdir: String) -> AsyncTask<BlockingTask<NativeRepo>> {
    spawn_task(move || {
        let git_path = Path::new(&gitdir);
        let meta = fs::metadata(git_path)
            .map_err(|e| git_err("IO_ERROR", format!("cannot stat {gitdir}: {e}")))?;
        if !meta.is_dir() {
            return Err(git_err("IO_ERROR", format!("{gitdir} is not a directory")));
        }
        if !git_path.join("HEAD").exists() {
            return Err(git_err(
                "IO_ERROR",
                format!("{gitdir} is not a valid git repository (missing HEAD)"),
            ));
        }
        if fs::symlink_metadata(git_path.join("commondir")).is_ok() {
            return Err(git_err(
                "IO_ERROR",
                format!("split commondir repository is not supported: {gitdir}"),
            ));
        }
        let repo = gix::open_opts(
            git_path,
            gix::open::Options::isolated().open_path_as_is(true),
        )
        .map_err(|e| git_err("IO_ERROR", format!("gitoxide cannot open {gitdir}: {e}")))?;
        Ok(NativeRepo {
            inner: RwLock::new(Some(Arc::new(repo.into_sync()))),
        })
    })
}

#[napi]
impl NativeRepo {
    #[napi]
    pub fn resolve_head(&self) -> Result<AsyncTask<BlockingTask<NativeHeadInfo>>> {
        let repo = self.sync_repo()?;
        Ok(spawn_task(move || resolve_head_sync(&repo.to_thread_local())))
    }

    #[napi]
    pub fn list_tree(
        &self,
        commit_oid: String,
        prefix: String,
        with_size: bool,
    ) -> Result<AsyncTask<BlockingTask<Option<Vec<NativeTreeEntry>>>>> {
        let repo = self.sync_repo()?;
        Ok(spawn_task(move || {
            let local = repo.to_thread_local();
            let cid = oid_of(&commit_oid)?;
            if !prefix.is_empty() && !is_valid_rel_path(&prefix, false) {
                return Err(git_err("INVALID_PATH", format!("invalid prefix: {prefix}")));
            }
            let Some(tree_id) = subtree_oid(&local, cid, &prefix)? else {
                return Ok(None);
            };
            let mut out = Vec::new();
            collect_tree_entries(
                &local,
                tree_id,
                "",
                with_size,
                None,
                None,
                &mut HashSet::new(),
                &mut out,
            )?;
            Ok(Some(out))
        }))
    }

    #[napi]
    pub fn walk_history(
        &self,
        from_commit: String,
        prefix: String,
        limit: f64,
        max_walk: f64,
    ) -> Result<AsyncTask<BlockingTask<Vec<NativeHistoryEntry>>>> {
        let to_bound = |v: f64| -> usize {
            if !v.is_finite() || v <= 0.0 {
                0
            } else if v >= (usize::MAX as f64) {
                usize::MAX
            } else {
                v.floor() as usize
            }
        };
        let repo = self.sync_repo()?;
        let limit = to_bound(limit);
        let max_walk = to_bound(max_walk);
        Ok(spawn_task(move || {
            walk_history_sync(&repo.to_thread_local(), &from_commit, &prefix, limit, max_walk)
        }))
    }

    #[napi]
    pub fn extract_tree(
        &self,
        commit_oid: String,
        prefix: String,
        dest_dir: String,
        only_paths: Option<Vec<String>>,
    ) -> Result<AsyncTask<BlockingTask<NativeExtractResult>>> {
        let repo = self.sync_repo()?;
        Ok(spawn_task(move || {
            extract_tree_sync(
                &repo.to_thread_local(),
                &commit_oid,
                &prefix,
                &dest_dir,
                only_paths.as_deref(),
            )
        }))
    }

    #[napi]
    pub fn prepare_commit(
        &self,
        input: RepoCommitInput,
    ) -> Result<AsyncTask<BlockingTask<NativePreparedCommit>>> {
        let repo = self.sync_repo()?;
        let owned = OwnedRepoCommitInput::from(input);
        Ok(spawn_task(move || {
            prepare_commit_sync(&repo.to_thread_local(), &owned)
        }))
    }

    #[napi]
    pub fn cas_ref(
        &self,
        ref_name: String,
        new_commit: String,
        expected_parent: Option<String>,
    ) -> Result<AsyncTask<BlockingTask<()>>> {
        let repo = self.sync_repo()?;
        Ok(spawn_task(move || {
            cas_ref_sync(
                &repo.to_thread_local(),
                &ref_name,
                &new_commit,
                expected_parent.as_deref(),
            )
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

/// Identifies the linked gitoxide version, e.g. `gitoxide 0.91`.
#[napi]
pub fn engine_version() -> String {
    format!("gitoxide {}", env!("GIX_VERSION"))
}
