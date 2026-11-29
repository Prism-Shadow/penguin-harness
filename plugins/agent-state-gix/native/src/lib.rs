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
#[cfg(not(unix))]
use std::path::PathBuf;
use std::sync::{Arc, RwLock};

use gix::objs::Write as _;
use napi::bindgen_prelude::{AsyncTask, Buffer};
use napi::{Env, Error, Result, Status, Task};
use napi_derive::napi;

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

/// Rejects SharedArrayBuffer-backed buffers before Rust ever constructs `&[u8]`.
pub struct SafeBytes(pub Vec<u8>);

impl napi::bindgen_prelude::TypeName for SafeBytes {
    fn type_name() -> &'static str {
        "Buffer"
    }
    fn value_type() -> napi::ValueType {
        napi::ValueType::Object
    }
}

impl napi::bindgen_prelude::ValidateNapiValue for SafeBytes {}

impl napi::bindgen_prelude::ToNapiValue for SafeBytes {
    unsafe fn to_napi_value(
        env: napi::sys::napi_env,
        val: Self,
    ) -> Result<napi::sys::napi_value> {
        <Buffer as napi::bindgen_prelude::ToNapiValue>::to_napi_value(env, Buffer::from(val.0))
    }
}

impl napi::bindgen_prelude::FromNapiValue for SafeBytes {
    unsafe fn from_napi_value(
        env: napi::sys::napi_env,
        napi_val: napi::sys::napi_value,
    ) -> Result<Self> {
        let mut is_ta = false;
        let status = napi::sys::napi_is_typedarray(env, napi_val, &mut is_ta);
        if status != napi::sys::Status::napi_ok || !is_ta {
            return Err(git_err("INVALID_PATH", "expected Buffer or Uint8Array for file body"));
        }
        let mut ta_type: napi::sys::napi_typedarray_type = 0;
        let mut byte_len: usize = 0;
        let mut data: *mut std::ffi::c_void = std::ptr::null_mut();
        let mut arraybuffer: napi::sys::napi_value = std::ptr::null_mut();
        let mut byte_offset: usize = 0;
        let status = napi::sys::napi_get_typedarray_info(
            env,
            napi_val,
            &mut ta_type,
            &mut byte_len,
            &mut data,
            &mut arraybuffer,
            &mut byte_offset,
        );
        if status != napi::sys::Status::napi_ok {
            return Err(git_err("INVALID_PATH", "failed to inspect file body buffer"));
        }
        // Reject wider typed arrays (e.g. Uint16Array) where `byte_len` is element count, not bytes (Minor #8).
        if ta_type != napi::sys::TypedarrayType::uint8_array
            && ta_type != napi::sys::TypedarrayType::uint8_clamped_array
        {
            return Err(git_err(
                "INVALID_PATH",
                "expected Buffer or Uint8Array for file body",
            ));
        }
        // Node-API `napi_is_arraybuffer` returns true ONLY for non-shared ArrayBuffer (false for SharedArrayBuffer).
        let mut is_ab = false;
        let ab_status = napi::sys::napi_is_arraybuffer(env, arraybuffer, &mut is_ab);
        if ab_status != napi::sys::Status::napi_ok || !is_ab {
            return Err(git_err(
                "INVALID_PATH",
                "SharedArrayBuffer-backed buffers are not supported",
            ));
        }
        if byte_len == 0 || data.is_null() {
            return Ok(SafeBytes(Vec::new()));
        }
        let slice = std::slice::from_raw_parts(data as *const u8, byte_len);
        Ok(SafeBytes(slice.to_vec()))
    }
}

fn is_safe_rel_path(rel: &str) -> bool {
    if rel.is_empty() || rel.starts_with('/') || rel.ends_with('/') {
        return false;
    }
    if rel.bytes().any(|b| b == 0 || b == b'\\' || b == b':') {
        return false;
    }
    for seg in rel.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            return false;
        }
        if seg.ends_with(' ') || seg.ends_with('.') {
            return false;
        }
        // Reject `.git` (case-insensitive) to match Git's update-index/verify_path rules.
        if seg.eq_ignore_ascii_case(".git") {
            return false;
        }
        let stem = seg.split('.').next().unwrap_or(seg);
        let upper = stem.to_ascii_uppercase();
        if matches!(
            upper.as_str(),
            "CON"
                | "PRN"
                | "AUX"
                | "NUL"
                | "COM1"
                | "COM2"
                | "COM3"
                | "COM4"
                | "COM5"
                | "COM6"
                | "COM7"
                | "COM8"
                | "COM9"
                | "LPT1"
                | "LPT2"
                | "LPT3"
                | "LPT4"
                | "LPT5"
                | "LPT6"
                | "LPT7"
                | "LPT8"
                | "LPT9"
        ) {
            return false;
        }
    }
    true
}
#[cfg(windows)]
fn is_win32_extractable_path(rel: &str) -> bool {
    // Reject characters forbidden by Win32 filesystems before writing any entry (Minor #5).
    !rel.bytes().any(|b| {
        b < 0x20 || matches!(b, b'<' | b'>' | b'"' | b'|' | b'?' | b'*')
    })
}

#[cfg(not(windows))]
fn is_win32_extractable_path(_rel: &str) -> bool {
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

/// Wraps a `File` and enforces exact expected length during streaming reads into the ODB.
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

#[cfg(windows)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct WinFileId {
    vol: u32,
    idx_hi: u32,
    idx_lo: u32,
}

#[cfg(windows)]
fn win_file_id(file: &File) -> io::Result<WinFileId> {
    use std::os::windows::io::AsRawHandle;
    #[repr(C)]
    struct FileTime {
        low: u32,
        high: u32,
    }
    #[repr(C)]
    struct ByHandleFileInformation {
        file_attributes: u32,
        creation_time: FileTime,
        last_access_time: FileTime,
        last_write_time: FileTime,
        volume_serial_number: u32,
        file_size_high: u32,
        file_size_low: u32,
        number_of_links: u32,
        file_index_high: u32,
        file_index_low: u32,
    }
    extern "system" {
        fn GetFileInformationByHandle(
            h_file: *mut std::ffi::c_void,
            lp_file_information: *mut ByHandleFileInformation,
        ) -> i32;
    }
    let mut info = std::mem::MaybeUninit::<ByHandleFileInformation>::zeroed();
    let ok = unsafe { GetFileInformationByHandle(file.as_raw_handle(), info.as_mut_ptr()) };
    if ok == 0 {
        return Err(io::Error::last_os_error());
    }
    let info = unsafe { info.assume_init() };
    Ok(WinFileId {
        vol: info.volume_serial_number,
        idx_hi: info.file_index_high,
        idx_lo: info.file_index_low,
    })
}

fn open_regular_source_file(path: &str) -> Result<File> {
    // Reject symlinks and non-regular files (e.g. FIFOs/sockets/dirs) BEFORE opening so a FIFO
    // cannot stall libuv workers indefinitely.
    let lmeta = fs::symlink_metadata(path)
        .map_err(|e| git_err("IO_ERROR", format!("cannot lstat {path}: {e}")))?;
    if !lmeta.file_type().is_file() {
        return Err(git_err(
            "INVALID_PATH",
            format!("source path is not a regular file: {path}"),
        ));
    }
    let mut opts = fs::OpenOptions::new();
    opts.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
        opts.custom_flags(FILE_FLAG_OPEN_REPARSE_POINT);
    }
    let file = opts
        .open(path)
        .map_err(|e| git_err("IO_ERROR", format!("cannot open {path}: {e}")))?;
    let fmeta = file
        .metadata()
        .map_err(|e| git_err("IO_ERROR", format!("cannot fstat {path}: {e}")))?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0000_0400;
        if (fmeta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0 {
            return Err(git_err(
                "INVALID_PATH",
                format!("opened descriptor is a reparse point: {path}"),
            ));
        }
    }
    if !fmeta.is_file() {
        return Err(git_err(
            "INVALID_PATH",
            format!("opened descriptor is not a regular file: {path}"),
        ));
    }
    // Verify opened descriptor matches pre-open lstat identity/metadata (Minor #8 parity with CLI).
    if fmeta.len() != lmeta.len() || fmeta.modified().ok() != lmeta.modified().ok() {
        return Err(git_err(
            "SOURCE_CHANGED",
            format!("{path} changed during open"),
        ));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if fmeta.dev() != lmeta.dev() || fmeta.ino() != lmeta.ino() {
            return Err(git_err(
                "SOURCE_CHANGED",
                format!("{path} inode changed during open"),
            ));
        }
    }
    Ok(file)
}

fn write_blob_from_file(repo: &gix::Repository, path: &str) -> Result<gix::hash::ObjectId> {
    let file = open_regular_source_file(path)?;
    let before = file
        .metadata()
        .map_err(|e| git_err("IO_ERROR", format!("cannot stat {path}: {e}")))?;
    #[cfg(windows)]
    let before_win_id = win_file_id(&file)
        .map_err(|e| git_err("IO_ERROR", format!("cannot query file id for {path}: {e}")))?;
    let expected = before.len();
    let before_mtime = before.modified().ok();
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
            ))
        }
        Err(e) => return Err(git_err("IO_ERROR", format!("cannot verify EOF of {path}: {e}"))),
    }
    let after = reader
        .file
        .metadata()
        .map_err(|e| git_err("IO_ERROR", format!("cannot restat {path}: {e}")))?;
    if after.len() != expected || (before_mtime.is_some() && after.modified().ok() != before_mtime) {
        return Err(git_err(
            "SOURCE_CHANGED",
            format!("{path} metadata changed during read"),
        ));
    }
    // Check pathname replacement parity with CLI/Dugite (Minor #8): reject if the pathname now
    // points to a different file identity, non-regular file, missing path, or modified metadata.
    let post_lstat = fs::symlink_metadata(path).map_err(|e| {
        git_err(
            "SOURCE_CHANGED",
            format!("{path} disappeared during read: {e}"),
        )
    })?;
    if !post_lstat.file_type().is_file()
        || post_lstat.len() != expected
        || (before_mtime.is_some() && post_lstat.modified().ok() != before_mtime)
    {
        return Err(git_err(
            "SOURCE_CHANGED",
            format!("{path} replaced during read"),
        ));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if post_lstat.dev() != before.dev() || post_lstat.ino() != before.ino() {
            return Err(git_err(
                "SOURCE_CHANGED",
                format!("{path} inode replaced during read"),
            ));
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
        const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0000_0400;
        let post_handle = fs::OpenOptions::new()
            .access_mode(0)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(path)
            .map_err(|e| git_err("SOURCE_CHANGED", format!("{path} replaced during read: {e}")))?;
        let post_meta = post_handle
            .metadata()
            .map_err(|e| git_err("SOURCE_CHANGED", format!("{path} restat failed: {e}")))?;
        if (post_meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0
            || !post_meta.is_file()
            || post_meta.len() != expected
            || (before_mtime.is_some() && post_meta.modified().ok() != before_mtime)
        {
            return Err(git_err(
                "SOURCE_CHANGED",
                format!("{path} replaced during read"),
            ));
        }
        let post_win_id = win_file_id(&post_handle)
            .map_err(|e| git_err("SOURCE_CHANGED", format!("{path} id check failed: {e}")))?;
        if post_win_id != before_win_id {
            return Err(git_err(
                "SOURCE_CHANGED",
                format!("{path} file identity replaced during read"),
            ));
        }
    }
    Ok(oid)
}

fn subtree_oid(
    repo: &gix::Repository,
    commit_id: gix::hash::ObjectId,
    prefix: &str,
) -> Result<Option<gix::hash::ObjectId>> {
    let commit = match repo.try_find_object(commit_id) {
        Ok(Some(obj)) => obj
            .try_into_commit()
            .map_err(|e| git_err("INVALID_OID", format!("{commit_id} is not a commit: {e}")))?,
        Ok(None) => return Ok(None),
        Err(e) => return Err(git_err("REPO_CORRUPT", format!("cannot read commit {commit_id}: {e}"))),
    };
    let mut tree_id = commit
        .tree_id()
        .map_err(|e| git_err("REPO_CORRUPT", format!("commit {commit_id} has no tree: {e}")))?
        .detach();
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
    // Validate that the final subtree OID actually exists as a tree object (Major #9).
    let _final_tree = repo
        .find_tree(tree_id)
        .map_err(|e| git_err("REPO_CORRUPT", format!("tree {tree_id} missing or corrupt: {e}")))?;
    Ok(Some(tree_id))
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
    tree_id: gix::hash::ObjectId,
    base: &str,
    with_size: bool,
    out: &mut Vec<NativeTreeEntry>,
) -> Result<()> {
    // Heap-iterative DFS preserving exact depth-first Git entry order with no artificial depth cap
    // (Minor #9); active-path cycle detection guards against corrupt self-referencing trees.
    let mut frames: Vec<(gix::hash::ObjectId, Vec<EitherEntry>)> = Vec::new();
    let mut active_trees: HashSet<gix::hash::ObjectId> = HashSet::new();

    let push_tree = |repo: &gix::Repository,
                     tid: gix::hash::ObjectId,
                     b: String,
                     frames: &mut Vec<(gix::hash::ObjectId, Vec<EitherEntry>)>,
                     active_trees: &mut HashSet<gix::hash::ObjectId>|
     -> Result<()> {
        if !active_trees.insert(tid) {
            return Err(git_err(
                "REPO_CORRUPT",
                format!("cyclic tree reference detected at {tid}"),
            ));
        }
        let tree = repo
            .find_tree(tid)
            .map_err(|e| git_err("REPO_CORRUPT", format!("tree {tid} missing: {e}")))?;
        let decoded = tree
            .decode()
            .map_err(|e| git_err("REPO_CORRUPT", format!("tree {tid} malformed: {e}")))?;
        let mut items = Vec::with_capacity(decoded.entries.len());
        for entry in decoded.entries {
            // Check entry mode BEFORE decoding filename so non-UTF-8 submodules/symlinks are skipped
            // per contract (Minor #4).
            let kind = entry.mode.kind();
            match kind {
                gix::object::tree::EntryKind::Tree => {
                    let name = std::str::from_utf8(entry.filename.as_ref())
                        .map_err(|_| {
                            git_err("INVALID_PATH", format!("non-UTF-8 tree entry name in tree {tid}"))
                        })?
                        .to_owned();
                    let rel = if b.is_empty() {
                        name
                    } else {
                        format!("{b}/{name}")
                    };
                    items.push(EitherEntry::Tree(entry.oid.to_owned(), rel));
                }
                gix::object::tree::EntryKind::Blob | gix::object::tree::EntryKind::BlobExecutable => {
                    let name = std::str::from_utf8(entry.filename.as_ref())
                        .map_err(|_| {
                            git_err("INVALID_PATH", format!("non-UTF-8 tree entry name in tree {tid}"))
                        })?
                        .to_owned();
                    let rel = if b.is_empty() {
                        name
                    } else {
                        format!("{b}/{name}")
                    };
                    let mode_str = if matches!(kind, gix::object::tree::EntryKind::BlobExecutable) {
                        "100755"
                    } else {
                        "100644"
                    };
                    let size = if with_size {
                        let hdr = repo.find_header(entry.oid).map_err(|e| {
                            git_err("REPO_CORRUPT", format!("blob {} missing: {e}", entry.oid))
                        })?;
                        if hdr.kind() != gix::object::Kind::Blob {
                            return Err(git_err(
                                "REPO_CORRUPT",
                                format!("entry {rel} points to {:?}, expected blob", hdr.kind()),
                            ));
                        }
                        Some(hdr.size() as f64)
                    } else {
                        None
                    };
                    items.push(EitherEntry::Blob(NativeTreeEntry {
                        rel,
                        oid: entry.oid.to_string(),
                        mode: mode_str.to_string(),
                        size,
                    }));
                }
                _ => {}
            }
        }
        items.reverse();
        frames.push((tid, items));
        Ok(())
    };

    push_tree(repo, tree_id, base.to_string(), &mut frames, &mut active_trees)?;
    while let Some((tid, items)) = frames.last_mut() {
        let Some(item) = items.pop() else {
            let done_tid = *tid;
            frames.pop();
            active_trees.remove(&done_tid);
            continue;
        };
        match item {
            EitherEntry::Blob(entry) => out.push(entry),
            EitherEntry::Tree(child_id, child_rel) => {
                push_tree(repo, child_id, child_rel, &mut frames, &mut active_trees)?;
            }
        }
    }
    Ok(())
}

enum EitherEntry {
    Blob(NativeTreeEntry),
    Tree(gix::hash::ObjectId, String),
}

#[napi(object)]
pub struct NativeHeadInfo {
    pub ref_name: String,
    pub commit: Option<String>,
}

fn resolve_head_once(repo: &gix::Repository) -> Result<(NativeHeadInfo, bool)> {
    let head = repo
        .head()
        .map_err(|e| git_err("INVALID_REF", format!("cannot read HEAD: {e}")))?;
    let Some(referent) = head.referent_name() else {
        return Err(git_err(
            "INVALID_REF",
            format!("{} has a detached HEAD", repo.git_dir().display()),
        ));
    };
    // Reject non-UTF-8 symbolic referents instead of looking up a lossy U+FFFD spelling (Major #15).
    let ref_name = std::str::from_utf8(referent.as_bstr().as_ref())
        .map_err(|_| git_err("INVALID_REF", "HEAD symbolic referent is not valid UTF-8"))?
        .to_owned();
    if head.is_unborn() {
        return Ok((
            NativeHeadInfo {
                ref_name,
                commit: None,
            },
            true,
        ));
    }
    let mut mutable = repo
        .find_reference(ref_name.as_str())
        .map_err(|e| git_err("INVALID_REF", format!("cannot resolve {ref_name}: {e}")))?;
    let id = mutable
        .peel_to_id()
        .map_err(|e| git_err("INVALID_REF", format!("{ref_name} is not a valid commit id: {e}")))?
        .detach();
    let _commit = repo.find_commit(id).map_err(|e| {
        git_err(
            "INVALID_REF",
            format!("{ref_name} ({id}) does not resolve to a commit object: {e}"),
        )
    })?;
    Ok((
        NativeHeadInfo {
            ref_name,
            commit: Some(id.to_string()),
        },
        false,
    ))
}

/// Reconfirm an apparently unborn HEAD with a freshly opened repository view (and fresh
/// `packed-refs` scan) so concurrent `git pack-refs --prune` cannot cause a mixed stale-packed +
/// pruned-loose view to report a born HEAD as unborn (R5 Major #17).
fn resolve_head_sync(repo: &gix::Repository) -> Result<NativeHeadInfo> {
    let (first, unborn) = resolve_head_once(repo)?;
    if !unborn {
        return Ok(first);
    }
    let git_dir = repo.git_dir();
    let mut last = first;
    let mut saw_exact_packed_witness = false;
    for _attempt in 0..3 {
        let fresh = gix::open_opts(git_dir, gix::open::Options::isolated().open_path_as_is(true)).map_err(|e| {
            git_err(
                "IO_ERROR",
                format!("cannot refresh repository {}: {e}", git_dir.display()),
            )
        })?;
        let (info, still_unborn) = resolve_head_once(&fresh)?;
        if !still_unborn {
            return Ok(info);
        }
        // Check freshly read packed-refs directly in case pack-and-prune published the branch
        // right between `fresh.head()`'s packed snapshot and its loose lookup.
        let packed = read_fresh_packed_refs(git_dir, fresh.object_hash())?;
        if packed
            .iter()
            .any(|(name, _)| name.as_slice() == info.ref_name.as_bytes())
        {
            saw_exact_packed_witness = true;
            last = info;
            continue;
        }
        return Ok(info);
    }
    // Never falsely report unborn when an exact packed-refs entry was positively witnessed
    // (e.g., shadowed by a conflicting loose ref path / ENOTDIR, R6 Minor #26).
    if saw_exact_packed_witness {
        return Err(git_err(
            "INVALID_REF",
            format!(
                "HEAD referent {} exists in packed-refs but could not be resolved",
                last.ref_name
            ),
        ));
    }
    Ok(last)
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
    if !prefix.is_empty() && !is_safe_rel_path(prefix) {
        return Err(git_err("INVALID_PATH", format!("unsafe prefix: {prefix}")));
    }
    let mut out = Vec::new();
    let start_id = oid_of(from_commit).map_err(|e| git_err("INVALID_OID", e.reason))?;
    if limit == 0 || max_walk == 0 {
        return Ok(out);
    }
    let shallow_set: HashSet<gix::hash::ObjectId> = match repo.shallow_commits() {
        Ok(Some(list)) => list.iter().copied().collect(),
        _ => HashSet::new(),
    };
    let mut oid = Some(start_id);
    let mut tree = subtree_oid(repo, start_id, prefix)?;
    let current = tree;
    let mut oldest: Option<(gix::hash::ObjectId, i64)> = None;
    let mut walked = 0usize;

    while let (Some(curr_oid), Some(curr_tree)) = (oid, tree) {
        if out.len() >= limit || walked >= max_walk {
            break;
        }
        walked += 1;
        let commit = repo.find_commit(curr_oid).map_err(|e| {
            git_err("REPO_CORRUPT", format!("cannot read commit {curr_oid}: {e}"))
        })?;
        let decoded = commit
            .decode()
            .map_err(|e| git_err("REPO_CORRUPT", format!("commit {curr_oid} malformed: {e}")))?;
        let committer_sig = decoded
            .committer()
            .map_err(|e| git_err("REPO_CORRUPT", format!("commit {curr_oid} committer invalid: {e}")))?;
        let committer_time = committer_sig
            .time()
            .map_err(|e| git_err("REPO_CORRUPT", format!("commit {curr_oid} committer time invalid: {e}")))?
            .seconds;
        oldest = Some((curr_oid, committer_time));
        let parent = if shallow_set.contains(&curr_oid) {
            None
        } else {
            decoded.parents().next()
        };
        let before = match parent {
            Some(p) => {
                // In a non-shallow repository, a referenced first-parent commit absent from ODB
                // is repository corruption, not subtree absence (Minor #11).
                match repo.try_find_object(p) {
                    Ok(Some(obj)) => {
                        obj.try_into_commit().map_err(|e| {
                            git_err("REPO_CORRUPT", format!("parent {p} of {curr_oid} is not a commit: {e}"))
                        })?;
                    }
                    Ok(None) => {
                        return Err(git_err(
                            "REPO_CORRUPT",
                            format!("missing parent commit {p} referenced by {curr_oid}"),
                        ));
                    }
                    Err(e) => {
                        return Err(git_err(
                            "REPO_CORRUPT",
                            format!("cannot read parent commit {p} of {curr_oid}: {e}"),
                        ));
                    }
                }
                subtree_oid(repo, p, prefix)?
            }
            None => None,
        };
        if before != Some(curr_tree) {
            out.push(NativeHistoryEntry {
                commit: curr_oid.to_string(),
                tree: curr_tree.to_string(),
                committer_time: committer_time as f64,
            });
        }
        oid = parent;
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

const EXTRACT_LOCK_NAME: &str = ".git";

#[cfg(unix)]
fn clear_errno() {
    #[cfg(any(target_os = "linux", target_os = "android"))]
    unsafe {
        *libc::__errno_location() = 0;
    }
    #[cfg(any(
        target_os = "macos",
        target_os = "ios",
        target_os = "freebsd",
        target_os = "openbsd",
        target_os = "netbsd",
        target_os = "dragonfly"
    ))]
    unsafe {
        *libc::__error() = 0;
    }
}

#[cfg(unix)]
struct PinnedExtractLockGuard {
    dir_fd: std::os::unix::io::RawFd,
    armed: bool,
}
#[cfg(unix)]
impl Drop for PinnedExtractLockGuard {
    fn drop(&mut self) {
        if self.armed {
            if let Ok(c_name) = std::ffi::CString::new(EXTRACT_LOCK_NAME) {
                unsafe {
                    libc::unlinkat(self.dir_fd, c_name.as_ptr(), 0);
                }
            }
        }
    }
}

#[cfg(not(unix))]
struct ExtractLockGuard {
    lock_path: std::path::PathBuf,
    armed: bool,
}
#[cfg(not(unix))]
impl Drop for ExtractLockGuard {
    fn drop(&mut self) {
        if self.armed {
            let _ = fs::remove_file(&self.lock_path);
        }
    }
}

#[cfg(windows)]
fn open_windows_pinned_dir(path: &Path, label: &str) -> Result<fs::File> {
    use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
    const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
    const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;
    const FILE_SHARE_READ: u32 = 0x0000_0001;
    const FILE_SHARE_WRITE: u32 = 0x0000_0002;
    // Omitting FILE_SHARE_DELETE prevents concurrent rename/delete/reparse-swap on Windows while pinned.
    let f = fs::OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
        .map_err(|e| git_err("IO_ERROR", format!("cannot pin {label}: {e}")))?;
    let meta = f
        .metadata()
        .map_err(|e| git_err("IO_ERROR", format!("cannot stat pinned {label}: {e}")))?;
    if (meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0 || !meta.is_dir() {
        return Err(git_err(
            "DEST_NOT_EMPTY",
            format!("{label} is a reparse point or not a real directory"),
        ));
    }
    Ok(f)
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
            let mut s = HashSet::with_capacity(paths.len());
            for p in paths {
                if !is_safe_rel_path(p) {
                    return Err(git_err("INVALID_PATH", format!("unsafe onlyPath: {p}")));
                }
                s.insert(p.as_str());
            }
            Some(s)
        }
        None => None,
    };

    // Open and pin `dest_dir` directly with no-follow/no-reparse FIRST (creating it only on ENOENT)
    // so there is zero pre-pin lstat/canonicalize gap, then reserve `.git` (forbidden in all valid
    // Git trees) inside that pinned inode for cross-engine mutual exclusion (R10 Majors #1 & #2).
    let dest = Path::new(dest_dir);
    #[cfg(unix)]
    let pinned_dest_dir = {
        use std::os::unix::ffi::OsStrExt;
        use std::os::unix::io::{FromRawFd, OwnedFd};
        let c_path = std::ffi::CString::new(dest.as_os_str().as_bytes())
            .map_err(|_| git_err("INVALID_PATH", format!("{dest_dir} contains NUL byte")))?;
        let open_dir = || unsafe {
            libc::open(
                c_path.as_ptr(),
                libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC,
            )
        };
        let mut raw_fd = open_dir();
        if raw_fd < 0 && io::Error::last_os_error().kind() == io::ErrorKind::NotFound {
            fs::create_dir_all(dest)
                .map_err(|e| git_err("IO_ERROR", format!("cannot create {dest_dir}: {e}")))?;
            raw_fd = open_dir();
        }
        if raw_fd < 0 {
            let e = io::Error::last_os_error();
            let raw = e.raw_os_error();
            if raw == Some(libc::ELOOP) || raw == Some(libc::ENOTDIR) {
                return Err(git_err(
                    "DEST_NOT_EMPTY",
                    format!("{dest_dir} exists and is not a real directory"),
                ));
            }
            return Err(git_err("IO_ERROR", format!("cannot pin {dest_dir}: {e}")));
        }
        unsafe { OwnedFd::from_raw_fd(raw_fd) }
    };
    #[cfg(unix)]
    let _lock_guard = {
        use std::os::unix::io::AsRawFd;
        let c_lock = std::ffi::CString::new(EXTRACT_LOCK_NAME).expect("static lock name");
        let lock_fd = unsafe {
            libc::openat(
                pinned_dest_dir.as_raw_fd(),
                c_lock.as_ptr(),
                libc::O_WRONLY | libc::O_CREAT | libc::O_EXCL | libc::O_NOFOLLOW | libc::O_CLOEXEC,
                0o600 as libc::c_uint,
            )
        };
        if lock_fd < 0 {
            let e = io::Error::last_os_error();
            if e.kind() == io::ErrorKind::AlreadyExists {
                return Err(git_err(
                    "DEST_NOT_EMPTY",
                    format!("{dest_dir} is currently locked or not empty"),
                ));
            }
            return Err(git_err("IO_ERROR", format!("cannot lock {dest_dir}: {e}")));
        }
        let guard = PinnedExtractLockGuard {
            dir_fd: pinned_dest_dir.as_raw_fd(),
            armed: true,
        };
        unsafe { libc::close(lock_fd) };
        guard
    };

    #[cfg(windows)]
    let _pinned_dest_handle = match open_windows_pinned_dir(dest, dest_dir) {
        Ok(f) => f,
        Err(_) => {
            match fs::symlink_metadata(dest) {
                Err(e) if e.kind() == io::ErrorKind::NotFound => {
                    fs::create_dir_all(dest)
                        .map_err(|e| git_err("IO_ERROR", format!("cannot create {dest_dir}: {e}")))?;
                    open_windows_pinned_dir(dest, dest_dir)?
                }
                Ok(_) => {
                    return Err(git_err(
                        "DEST_NOT_EMPTY",
                        format!("{dest_dir} exists and is not a real directory"),
                    ));
                }
                Err(e) => {
                    return Err(git_err("IO_ERROR", format!("cannot lstat {dest_dir}: {e}")));
                }
            }
        }
    };
    #[cfg(not(unix))]
    let canonical_dest = dest.to_path_buf();
    #[cfg(windows)]
    let mut _pinned_subdirs: Vec<fs::File> = Vec::new();
    #[cfg(not(unix))]
    let _lock_guard = {
        let lock_path = canonical_dest.join(EXTRACT_LOCK_NAME);
        let mut opts = fs::OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            opts.custom_flags(0x0020_0000); // FILE_FLAG_OPEN_REPARSE_POINT
        }
        let lock_file = opts.open(&lock_path).map_err(|e| {
            if e.kind() == io::ErrorKind::AlreadyExists {
                git_err("DEST_NOT_EMPTY", format!("{dest_dir} is currently locked or not empty"))
            } else {
                git_err("IO_ERROR", format!("cannot lock {dest_dir}: {e}"))
            }
        })?;
        let guard = ExtractLockGuard {
            lock_path,
            armed: true,
        };
        drop(lock_file);
        guard
    };

    #[cfg(unix)]
    {
        use std::os::unix::io::AsRawFd;
        let dup_fd = unsafe { libc::fcntl(pinned_dest_dir.as_raw_fd(), libc::F_DUPFD_CLOEXEC, 0) };
        if dup_fd < 0 {
            let e = io::Error::last_os_error();
            return Err(git_err("IO_ERROR", format!("cannot dup pinned fd for {dest_dir}: {e}")));
        }
        let dirp = unsafe { libc::fdopendir(dup_fd) };
        if dirp.is_null() {
            let e = io::Error::last_os_error();
            unsafe { libc::close(dup_fd) };
            return Err(git_err("IO_ERROR", format!("cannot read {dest_dir}: {e}")));
        }
        let mut non_empty = false;
        let mut read_err: Option<io::Error> = None;
        loop {
            clear_errno();
            let ent = unsafe { libc::readdir(dirp) };
            if ent.is_null() {
                let e = io::Error::last_os_error();
                if e.raw_os_error().unwrap_or(0) != 0 {
                    read_err = Some(e);
                }
                break;
            }
            let name = unsafe { std::ffi::CStr::from_ptr((*ent).d_name.as_ptr()) }.to_bytes();
            if name != b"." && name != b".." && name != EXTRACT_LOCK_NAME.as_bytes() {
                non_empty = true;
                break;
            }
        }
        unsafe { libc::closedir(dirp) };
        if let Some(e) = read_err {
            return Err(git_err("IO_ERROR", format!("cannot read {dest_dir}: {e}")));
        }
        if non_empty {
            return Err(git_err("DEST_NOT_EMPTY", format!("{dest_dir} is not empty")));
        }
    }
    #[cfg(not(unix))]
    {
        let rd = fs::read_dir(&canonical_dest)
            .map_err(|e| git_err("IO_ERROR", format!("cannot read {dest_dir}: {e}")))?;
        for item in rd {
            let ent = item.map_err(|e| git_err("IO_ERROR", format!("cannot read {dest_dir}: {e}")))?;
            if ent.file_name().to_string_lossy() != EXTRACT_LOCK_NAME {
                return Err(git_err("DEST_NOT_EMPTY", format!("{dest_dir} is not empty")));
            }
        }
    }

    let Some(tree_id) = subtree_oid(repo, commit_id, prefix)? else {
        return Ok(NativeExtractResult {
            files: Vec::new(),
            total_bytes: 0.0,
        });
    };

    let mut entries = Vec::new();
    collect_tree_entries(repo, tree_id, "", false, &mut entries)?;

    let selected: Vec<NativeTreeEntry> = match only_set {
        Some(ref set) => entries
            .into_iter()
            .filter(|e| set.contains(e.rel.as_str()))
            .collect(),
        None => entries,
    };

    // Preflight all selected paths against destination platform constraints BEFORE writing (Minor #5).
    for entry in &selected {
        if !is_safe_rel_path(&entry.rel) || !is_win32_extractable_path(&entry.rel) {
            return Err(git_err(
                "INVALID_PATH",
                format!("tree entry has unsafe or unextractable path: {}", entry.rel),
            ));
        }
    }

    let mut files = Vec::new();
    let mut total_bytes: u64 = 0;
    // Track exact relative directory spellings created in this run so case-insensitive FS merges fail loudly.
    let mut created_dirs: HashSet<String> = HashSet::new();

    for entry in selected {
        let blob_id = oid_of(&entry.oid).map_err(|e| git_err("REPO_CORRUPT", e.reason))?;
        let obj = repo
            .find_object(blob_id)
            .map_err(|e| git_err("REPO_CORRUPT", format!("blob {blob_id} missing: {e}")))?;
        if obj.kind != gix::object::Kind::Blob {
            return Err(git_err(
                "REPO_CORRUPT",
                format!(
                    "tree entry {} points to {:?}, expected blob",
                    entry.rel, obj.kind
                ),
            ));
        }

        let parts: Vec<&str> = entry.rel.split('/').collect();
        #[cfg(unix)]
        let mut f: fs::File = {
            use std::os::unix::io::{AsRawFd, FromRawFd, OwnedFd};
            let mut held_parent: Option<OwnedFd> = None;
            let mut cur_fd = pinned_dest_dir.as_raw_fd();
            let mut cur_rel = String::new();
            for dir_part in &parts[..parts.len() - 1] {
                if !cur_rel.is_empty() {
                    cur_rel.push('/');
                }
                cur_rel.push_str(dir_part);
                let c_part = std::ffi::CString::new(*dir_part)
                    .map_err(|_| git_err("INVALID_PATH", format!("NUL byte in {cur_rel}")))?;
                if !created_dirs.contains(&cur_rel) {
                    if unsafe { libc::mkdirat(cur_fd, c_part.as_ptr(), 0o777) } != 0 {
                        let e = io::Error::last_os_error();
                        if e.kind() == io::ErrorKind::AlreadyExists {
                            return Err(git_err(
                                "INVALID_PATH",
                                format!("directory case or path collision at {cur_rel}"),
                            ));
                        }
                        return Err(git_err(
                            "IO_ERROR",
                            format!("cannot create directory {cur_rel}: {e}"),
                        ));
                    }
                    created_dirs.insert(cur_rel.clone());
                }
                let next_fd = unsafe {
                    libc::openat(
                        cur_fd,
                        c_part.as_ptr(),
                        libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC,
                    )
                };
                if next_fd < 0 {
                    let e = io::Error::last_os_error();
                    return Err(git_err(
                        "IO_ERROR",
                        format!("cannot traverse directory {cur_rel}: {e}"),
                    ));
                }
                let owned = unsafe { OwnedFd::from_raw_fd(next_fd) };
                cur_fd = owned.as_raw_fd();
                held_parent = Some(owned);
            }
            let c_leaf = std::ffi::CString::new(parts[parts.len() - 1])
                .map_err(|_| git_err("INVALID_PATH", format!("NUL byte in {}", entry.rel)))?;
            let mode: libc::mode_t = if entry.mode == "100755" { 0o777 } else { 0o666 };
            let file_fd = unsafe {
                libc::openat(
                    cur_fd,
                    c_leaf.as_ptr(),
                    libc::O_WRONLY | libc::O_CREAT | libc::O_EXCL | libc::O_NOFOLLOW | libc::O_CLOEXEC,
                    mode as libc::c_uint,
                )
            };
            drop(held_parent);
            if file_fd < 0 {
                let e = io::Error::last_os_error();
                if e.kind() == io::ErrorKind::AlreadyExists {
                    return Err(git_err(
                        "INVALID_PATH",
                        format!("file case or path collision at {}", entry.rel),
                    ));
                }
                return Err(git_err("IO_ERROR", format!("cannot create {}: {e}", entry.rel)));
            }
            unsafe { fs::File::from_raw_fd(file_fd) }
        };
        #[cfg(not(unix))]
        let mut f: fs::File = {
            // Create parent directories one component at a time under `canonical_dest` without
            // silently merging case-colliding spellings, pinning each dir handle on Windows (no FILE_SHARE_DELETE).
            let mut cur_dir = canonical_dest.clone();
            let mut cur_rel = String::new();
            for dir_part in &parts[..parts.len() - 1] {
                if !cur_rel.is_empty() {
                    cur_rel.push('/');
                }
                cur_rel.push_str(dir_part);
                cur_dir.push(dir_part);
                if !created_dirs.contains(&cur_rel) {
                    fs::create_dir(&cur_dir).map_err(|e| {
                        if e.kind() == io::ErrorKind::AlreadyExists {
                            git_err(
                                "INVALID_PATH",
                                format!("directory case or path collision at {cur_rel}"),
                            )
                        } else {
                            git_err("IO_ERROR", format!("cannot create directory {cur_rel}: {e}"))
                        }
                    })?;
                    #[cfg(windows)]
                    {
                        _pinned_subdirs.push(open_windows_pinned_dir(&cur_dir, &cur_rel)?);
                    }
                    created_dirs.insert(cur_rel.clone());
                }
            }
            let target = cur_dir.join(parts[parts.len() - 1]);
            let mut open_opts = fs::OpenOptions::new();
            open_opts.write(true).create_new(true);
            #[cfg(windows)]
            {
                use std::os::windows::fs::OpenOptionsExt;
                open_opts.custom_flags(0x0020_0000); // FILE_FLAG_OPEN_REPARSE_POINT
            }
            open_opts.open(&target).map_err(|e| {
                if e.kind() == io::ErrorKind::AlreadyExists {
                    git_err(
                        "INVALID_PATH",
                        format!("file case or path collision at {}", entry.rel),
                    )
                } else {
                    git_err("IO_ERROR", format!("cannot create {}: {e}", entry.rel))
                }
            })?
        };
        f.write_all(&obj.data)
            .map_err(|e| git_err("IO_ERROR", format!("cannot write {}: {e}", entry.rel)))?;
        total_bytes += obj.data.len() as u64;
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
    /// Present for `kind: "bytes"`.
    pub body: Option<SafeBytes>,
    /// "100644" (default) or "100755".
    pub mode: Option<String>,
}

#[napi(object)]
pub struct RepoCommitInput {
    pub parent: Option<String>,
    pub prefix: String,
    /// "replace", "patch", or "graft"
    pub change_kind: String,
    /// For "replace": None removes prefix; Some(list) replaces prefix. For "patch": files to upsert.
    pub files: Option<Vec<RepoCommitFileInput>>,
    /// For "patch": relative paths under prefix to remove.
    pub remove: Option<Vec<String>>,
    /// For "graft": existing tree OID to graft directly at prefix (None removes prefix).
    pub graft_tree: Option<String>,
    pub message: String,
    pub author: IdentityInput,
    pub committer: IdentityInput,
}

#[napi(object)]
pub struct NativePreparedCommit {
    pub commit: String,
    pub tree: String,
}

fn validate_identity_field(value: &str, field: &str) -> Result<()> {
    if value.is_empty()
        || value
            .bytes()
            .any(|b| b == 0 || b == b'\n' || b == b'\r' || b == b'<' || b == b'>')
    {
        return Err(git_err(
            "INVALID_PATH",
            format!("invalid identity {field}: must be non-empty and free of NUL/CR/LF/< / >"),
        ));
    }
    Ok(())
}

fn signature_of(identity: &IdentityInput) -> Result<gix::actor::Signature> {
    validate_identity_field(&identity.name, "name")?;
    validate_identity_field(&identity.email, "email")?;
    if !identity.when_seconds.is_finite() || identity.when_seconds < 0.0 {
        return Err(git_err(
            "INVALID_PATH",
            format!("invalid commit timestamp: {}", identity.when_seconds),
        ));
    }
    let time_str = format!(
        "{} {}",
        identity.when_seconds as i64,
        zone_of(identity.when_offset_minutes)
    );
    let sig_ref = gix::actor::SignatureRef {
        name: identity.name.as_bytes().into(),
        email: identity.email.as_bytes().into(),
        time: &time_str,
    };
    sig_ref
        .to_owned()
        .map_err(|e| git_err("INVALID_PATH", format!("invalid signature time: {e}")))
}

struct OwnedRepoCommitFileInput {
    rel: String,
    file_path: Option<String>,
    body: Option<Vec<u8>>,
    mode: Option<String>,
}

struct OwnedRepoCommitInput {
    parent: Option<String>,
    prefix: String,
    change_kind: String,
    files: Option<Vec<OwnedRepoCommitFileInput>>,
    remove: Option<Vec<String>>,
    graft_tree: Option<String>,
    message: String,
    author: IdentityInput,
    committer: IdentityInput,
}

impl From<RepoCommitInput> for OwnedRepoCommitInput {
    fn from(v: RepoCommitInput) -> Self {
        OwnedRepoCommitInput {
            parent: v.parent,
            prefix: v.prefix,
            change_kind: v.change_kind,
            files: v.files.map(|list| {
                list.into_iter()
                    .map(|f| OwnedRepoCommitFileInput {
                        rel: f.rel,
                        file_path: f.file_path,
                        // Copy JS-backed Buffer synchronously on the JS thread to avoid UB.
                        body: f.body.map(|b| b.0),
                        mode: f.mode,
                    })
                    .collect()
            }),
            remove: v.remove,
            graft_tree: v.graft_tree,
            message: v.message,
            author: v.author,
            committer: v.committer,
        }
    }
}

fn prepare_commit_sync(
    repo: &gix::Repository,
    input: &OwnedRepoCommitInput,
) -> Result<NativePreparedCommit> {
    if !input.prefix.is_empty() && !is_safe_rel_path(&input.prefix) {
        return Err(git_err(
            "INVALID_PATH",
            format!("unsafe prefix: {}", input.prefix),
        ));
    }
    // Contract reserves branch creation strictly for null/None; empty string is INVALID_OID (Minor #6).
    let parent = match input.parent.as_deref() {
        Some(hex) => Some(oid_of(hex).map_err(|e| git_err("INVALID_OID", e.reason))?),
        None => None,
    };
    let parent_tree: gix::hash::ObjectId = match parent {
        Some(id) => {
            let obj = repo
                .try_find_object(id)
                .map_err(|e| git_err("REPO_CORRUPT", format!("cannot read parent {id}: {e}")))?
                .ok_or_else(|| git_err("PARENT_NOT_FOUND", format!("parent {id} is not in repository")))?;
            let tid = obj
                .try_into_commit()
                .map_err(|e| git_err("INVALID_OID", format!("parent {id} is not a commit: {e}")))?
                .tree_id()
                .map_err(|e| git_err("REPO_CORRUPT", format!("parent {id} has no tree: {e}")))?
                .detach();
            // Validate parent's advertised root tree exists & is a tree BEFORE choosing foundation (R9 Minor #2).
            let tree_obj = repo
                .try_find_object(tid)
                .map_err(|e| git_err("REPO_CORRUPT", format!("cannot read parent tree {tid}: {e}")))?
                .ok_or_else(|| git_err("REPO_CORRUPT", format!("parent {id} tree {tid} is missing")))?;
            if tree_obj.kind != gix::object::Kind::Tree {
                return Err(git_err(
                    "REPO_CORRUPT",
                    format!("parent {id} tree {tid} is {:?}, expected tree", tree_obj.kind),
                ));
            }
            tid
        }
        None => gix::hash::ObjectId::empty_tree(repo.object_hash()),
    };

    let foundation = if (input.change_kind == "replace" || input.change_kind == "graft")
        && input.prefix.is_empty()
    {
        gix::hash::ObjectId::empty_tree(repo.object_hash())
    } else {
        parent_tree
    };

    // Reject scoped edits that would silently evict a tracked file ancestor outside `prefix` (Major #13).
    let writing_under_prefix = match input.change_kind.as_str() {
        "replace" => input.files.as_ref().map_or(false, |xs| !xs.is_empty()),
        "patch" => input.files.as_ref().map_or(false, |xs| !xs.is_empty()),
        "graft" => input.graft_tree.is_some(),
        _ => false,
    };
    if parent.is_some() && !input.prefix.is_empty() && writing_under_prefix {
        let segs: Vec<&str> = input.prefix.split('/').collect();
        let check_len = if input.change_kind == "patch" {
            segs.len()
        } else {
            segs.len().saturating_sub(1)
        };
        let mut cur_tree_id = parent_tree;
        let mut anc_path = String::new();
        for seg in &segs[..check_len] {
            if !anc_path.is_empty() {
                anc_path.push('/');
            }
            anc_path.push_str(seg);
            let tree = repo
                .find_tree(cur_tree_id)
                .map_err(|e| git_err("REPO_CORRUPT", format!("tree {cur_tree_id} missing: {e}")))?;
            let decoded = tree
                .decode()
                .map_err(|e| git_err("REPO_CORRUPT", format!("tree {cur_tree_id} malformed: {e}")))?;
            let mut next_tree = None;
            for entry in decoded.entries {
                if entry.filename == seg.as_bytes() {
                    if entry.mode.is_tree() {
                        next_tree = Some(entry.oid.to_owned());
                    } else {
                        return Err(git_err(
                            "INVALID_PATH",
                            format!("scoped edit under {} conflicts with tracked file at {anc_path}", input.prefix),
                        ));
                    }
                    break;
                }
            }
            match next_tree {
                Some(tid) => cur_tree_id = tid,
                None => break,
            }
        }
    }

    let mut editor = repo
        .edit_tree(foundation)
        .map_err(|e| git_err("REPO_CORRUPT", format!("cannot edit tree: {e}")))?;

    match input.change_kind.as_str() {
        "replace" => {
            if !input.prefix.is_empty() && parent.is_some() {
                editor
                    .remove(input.prefix.as_str())
                    .map_err(|e| git_err("IO_ERROR", format!("cannot clear {}: {e}", input.prefix)))?;
            }
            if let Some(ref files) = input.files {
                for file in files {
                    if !is_safe_rel_path(&file.rel) {
                        return Err(git_err("INVALID_PATH", format!("unsafe path: {}", file.rel)));
                    }
                    let blob_id = match (&file.file_path, &file.body) {
                        (Some(path), _) => write_blob_from_file(repo, path)?,
                        (None, Some(buf)) => repo
                            .write_blob(buf.as_slice())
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
                    let full_path = join_prefix(&input.prefix, &file.rel);
                    editor
                        .upsert(full_path.as_str(), kind, blob_id)
                        .map_err(|e| git_err("IO_ERROR", format!("cannot upsert {full_path}: {e}")))?;
                }
            }
        }
        "patch" => {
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
                    if !is_safe_rel_path(&file.rel) {
                        return Err(git_err("INVALID_PATH", format!("unsafe path: {}", file.rel)));
                    }
                    let blob_id = match (&file.file_path, &file.body) {
                        (Some(path), _) => write_blob_from_file(repo, path)?,
                        (None, Some(buf)) => repo
                            .write_blob(buf.as_slice())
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
                    let full_path = join_prefix(&input.prefix, &file.rel);
                    editor
                        .upsert(full_path.as_str(), kind, blob_id)
                        .map_err(|e| git_err("IO_ERROR", format!("cannot upsert {full_path}: {e}")))?;
                }
            }
        }
        "graft" => {
            if !input.prefix.is_empty() && parent.is_some() {
                editor
                    .remove(input.prefix.as_str())
                    .map_err(|e| git_err("IO_ERROR", format!("cannot clear {}: {e}", input.prefix)))?;
            }
            if let Some(ref tree_hex) = input.graft_tree {
                let graft_oid = oid_of(tree_hex).map_err(|e| git_err("INVALID_OID", e.reason))?;
                let _tree = repo.find_tree(graft_oid).map_err(|e| {
                    git_err("INVALID_OID", format!("graft tree {graft_oid} is not a valid tree: {e}"))
                })?;
                if !input.prefix.is_empty() {
                    editor
                        .upsert(
                            input.prefix.as_str(),
                            gix::object::tree::EntryKind::Tree,
                            graft_oid,
                        )
                        .map_err(|e| {
                            git_err("IO_ERROR", format!("cannot graft tree at {}: {e}", input.prefix))
                        })?;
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

    let tree_id = if input.change_kind == "graft" && input.prefix.is_empty() {
        match input.graft_tree.as_deref() {
            Some(tree_hex) => oid_of(tree_hex).map_err(|e| git_err("INVALID_OID", e.reason))?,
            None => gix::hash::ObjectId::empty_tree(repo.object_hash()),
        }
    } else {
        editor
            .write()
            .map_err(|e| git_err("IO_ERROR", format!("cannot write tree: {e}")))?
            .detach()
    };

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


#[cfg(not(unix))]
struct RefLockGuard {
    path: std::path::PathBuf,
    armed: bool,
}
#[cfg(not(unix))]
impl Drop for RefLockGuard {
    fn drop(&mut self) {
        if self.armed {
            let _ = fs::remove_file(&self.path);
        }
    }
}

enum LooseRefState {
    Absent,
    Directory,
    Object(gix::hash::ObjectId),
    Symbolic,
    Invalid,
}

const MAX_LOOSE_REF_BYTES: usize = 64 * 1024;
const MAX_PACKED_REFS_BYTES: usize = 32 * 1024 * 1024;

/// Open a regular metadata file without following symlinks or blocking on FIFOs/special files,
/// verify `fstat` is a regular file, and read at most `max_bytes` (R9 Plugin Major #5).
fn read_regular_file_bounded(path: &Path, max_bytes: usize, label: &str) -> Result<Option<Vec<u8>>> {
    let mut opts = fs::OpenOptions::new();
    opts.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.custom_flags(libc::O_NONBLOCK | libc::O_NOFOLLOW | libc::O_CLOEXEC);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        opts.custom_flags(0x0020_0000); // FILE_FLAG_OPEN_REPARSE_POINT
    }
    let file = match opts.open(path) {
        Ok(f) => f,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => {
            #[cfg(unix)]
            if matches!(e.raw_os_error(), Some(libc::ELOOP) | Some(libc::EISDIR)) {
                return Err(git_err("REPO_CORRUPT", format!("{label} is not a regular file")));
            }
            return Err(git_err("IO_ERROR", format!("cannot open {label}: {e}")));
        }
    };
    let meta = file
        .metadata()
        .map_err(|e| git_err("IO_ERROR", format!("cannot fstat {label}: {e}")))?;
    if !meta.file_type().is_file() {
        return Err(git_err("REPO_CORRUPT", format!("{label} is not a regular file")));
    }
    if meta.len() as usize > max_bytes {
        return Err(git_err("REPO_CORRUPT", format!("{label} exceeds maximum size")));
    }
    let mut buf = Vec::with_capacity(meta.len().min(max_bytes as u64) as usize);
    use std::io::Read;
    file.take((max_bytes as u64) + 1)
        .read_to_end(&mut buf)
        .map_err(|e| git_err("IO_ERROR", format!("cannot read {label}: {e}")))?;
    if buf.len() > max_bytes {
        return Err(git_err("REPO_CORRUPT", format!("{label} exceeds maximum size")));
    }
    Ok(Some(buf))
}

fn decode_loose_ref_bytes(
    bytes: &[u8],
    full_name: &gix::refs::FullName,
    object_hash: gix::hash::Kind,
) -> LooseRefState {
    let hex_len = object_hash.len_in_hex();
    if !bytes.starts_with(b"ref:") {
        // Match Git's `parse_loose_ref_contents` delimiter check: exact hex OID followed ONLY by
        // optional ASCII whitespace (rejecting e.g. `<oid>!` that gix-ref 0.70 accepts, R6 Major #22).
        if bytes.len() < hex_len
            || !bytes[..hex_len].iter().all(|b| b.is_ascii_hexdigit())
            || !bytes[hex_len..]
                .iter()
                .all(|b| matches!(b, b' ' | b'\t' | b'\r' | b'\n'))
        {
            return LooseRefState::Invalid;
        }
    }
    match gix::refs::file::loose::Reference::try_from_path(full_name.clone(), bytes, object_hash) {
        Ok(loose_ref) => match loose_ref.target {
            gix::refs::Target::Object(oid) => LooseRefState::Object(oid),
            gix::refs::Target::Symbolic(_) => LooseRefState::Symbolic,
        },
        Err(_) => LooseRefState::Invalid,
    }
}

/// Decode a loose ref file under lock using gitoxide's canonical loose-ref parser (R5 Minor #23).
/// On Unix, reads relative to the pinned parent directory fd with `O_NONBLOCK | O_NOFOLLOW` so
/// neither parent swaps nor FIFOs can redirect or hang commit/close (R9 Plugin Majors #3 & #5).
#[cfg(unix)]
fn read_loose_ref_at_pinned_parent(
    parent_fd: std::os::unix::io::RawFd,
    leaf: &str,
    full_name: &gix::refs::FullName,
    object_hash: gix::hash::Kind,
) -> Result<LooseRefState> {
    use std::io::Read;
    use std::os::unix::io::FromRawFd;
    let c_leaf = std::ffi::CString::new(leaf)
        .map_err(|_| git_err("INVALID_REF", format!("NUL byte in ref leaf {leaf}")))?;
    let raw_fd = unsafe {
        libc::openat(
            parent_fd,
            c_leaf.as_ptr(),
            libc::O_RDONLY | libc::O_NONBLOCK | libc::O_NOFOLLOW | libc::O_CLOEXEC,
        )
    };
    if raw_fd < 0 {
        let e = io::Error::last_os_error();
        if e.kind() == io::ErrorKind::NotFound {
            return Ok(LooseRefState::Absent);
        }
        let raw = e.raw_os_error();
        if raw == Some(libc::ELOOP) {
            return Ok(LooseRefState::Invalid);
        }
        if raw == Some(libc::EISDIR) {
            return Ok(LooseRefState::Directory);
        }
        return Err(git_err("IO_ERROR", format!("cannot open loose ref {leaf}: {e}")));
    }
    let file = unsafe { fs::File::from_raw_fd(raw_fd) };
    let meta = file
        .metadata()
        .map_err(|e| git_err("IO_ERROR", format!("cannot fstat loose ref {leaf}: {e}")))?;
    if meta.is_dir() {
        return Ok(LooseRefState::Directory);
    }
    if !meta.file_type().is_file() {
        return Ok(LooseRefState::Invalid);
    }
    if meta.len() as usize > MAX_LOOSE_REF_BYTES {
        return Ok(LooseRefState::Invalid);
    }
    let mut bytes = Vec::with_capacity(meta.len().min(MAX_LOOSE_REF_BYTES as u64) as usize);
    file.take((MAX_LOOSE_REF_BYTES as u64) + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| git_err("IO_ERROR", format!("cannot read loose ref {leaf}: {e}")))?;
    if bytes.len() > MAX_LOOSE_REF_BYTES {
        return Ok(LooseRefState::Invalid);
    }
    Ok(decode_loose_ref_bytes(&bytes, full_name, object_hash))
}

#[cfg(not(unix))]
fn read_loose_ref_under_lock(
    ref_path: &Path,
    full_name: &gix::refs::FullName,
    object_hash: gix::hash::Kind,
) -> Result<LooseRefState> {
    let meta = match fs::symlink_metadata(ref_path) {
        Ok(m) => m,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(LooseRefState::Absent),
        Err(e) => {
            return Err(git_err(
                "IO_ERROR",
                format!("cannot stat loose ref {}: {e}", ref_path.display()),
            ))
        }
    };
    if meta.file_type().is_symlink() {
        return Ok(LooseRefState::Invalid);
    }
    if meta.is_dir() {
        return Ok(LooseRefState::Directory);
    }
    if !meta.file_type().is_file() {
        return Ok(LooseRefState::Invalid);
    }
    let Some(bytes) = read_regular_file_bounded(
        ref_path,
        MAX_LOOSE_REF_BYTES,
        &format!("loose ref {}", ref_path.display()),
    )?
    else {
        return Ok(LooseRefState::Absent);
    };
    Ok(decode_loose_ref_bytes(&bytes, full_name, object_hash))
}

/// Read `$GIT_DIR/packed-refs` directly from disk and parse with gitoxide's canonical packed-refs
/// parser (R5 Minor #23). Opens with `O_NONBLOCK | O_NOFOLLOW` and checks regular file (R9 Major #5).
fn read_fresh_packed_refs(
    git_dir: &Path,
    object_hash: gix::hash::Kind,
) -> Result<Vec<(Vec<u8>, gix::hash::ObjectId)>> {
    let packed_path = git_dir.join("packed-refs");
    let Some(bytes) = read_regular_file_bounded(
        &packed_path,
        MAX_PACKED_REFS_BYTES,
        &format!("packed-refs {}", packed_path.display()),
    )?
    else {
        return Ok(Vec::new());
    };
    if bytes.is_empty() {
        return Ok(Vec::new());
    }
    let buf = gix::refs::packed::Buffer::from_bytes(&bytes, object_hash).map_err(|e| {
        git_err("REPO_CORRUPT", format!("corrupt packed-refs: {e}"))
    })?;
    let iter = buf.iter().map_err(|e| {
        git_err("REPO_CORRUPT", format!("cannot iterate packed-refs: {e}"))
    })?;
    let mut out = Vec::new();
    for item in iter {
        let r = item.map_err(|e| {
            git_err("REPO_CORRUPT", format!("malformed packed-refs entry: {e}"))
        })?;
        let name_bytes = AsRef::<[u8]>::as_ref(r.name.as_bstr()).to_vec();
        let oid = r.target();
        out.push((name_bytes, oid));
    }
    Ok(out)
}

/// Acquire `$GIT_DIR/packed-refs.lock` with bounded backoff so null-parent ref creation coordinates
/// with concurrent `git pack-refs --prune` (matching Git's lock order: `packed-refs.lock` before
/// `<ref>.lock`, R5 Major #11).
#[cfg(not(unix))]
fn acquire_packed_refs_lock(git_dir: &Path) -> Result<RefLockGuard> {
    let lock_path = git_dir.join("packed-refs.lock");
    for attempt in 0..100 {
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&lock_path)
        {
            Ok(_file) => {
                return Ok(RefLockGuard {
                    path: lock_path,
                    armed: true,
                });
            }
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
                if attempt + 1 == 100 {
                    return Err(git_err(
                        "CAS_CONFLICT",
                        "packed-refs is locked by a concurrent writer",
                    ));
                }
                std::thread::sleep(std::time::Duration::from_millis(5));
            }
            Err(e) => {
                return Err(git_err(
                    "IO_ERROR",
                    format!("cannot lock packed-refs {}: {e}", lock_path.display()),
                ));
            }
        }
    }
    Err(git_err("CAS_CONFLICT", "packed-refs is locked"))
}

/// Track newly created parent directories under `$GIT_DIR/refs/` AND pin the entire parent chain
/// through lock, read, rename, and cleanup so no ancestor can be swapped mid-CAS (R9 Major #3).
#[cfg(unix)]
struct PinnedRefParents {
    /// Held open for the duration of CAS: `[git_dir, seg0, ..., parent]`.
    fds: Vec<std::os::unix::io::OwnedFd>,
    /// `(parent_fd_index, created_child_name)` for rollback via `unlinkat(..., AT_REMOVEDIR)`.
    created: Vec<(usize, std::ffi::CString)>,
    armed: bool,
}
#[cfg(unix)]
impl PinnedRefParents {
    fn leaf_parent_fd(&self) -> std::os::unix::io::RawFd {
        use std::os::unix::io::AsRawFd;
        self.fds.last().expect("at least git_dir fd").as_raw_fd()
    }
}
#[cfg(unix)]
impl Drop for PinnedRefParents {
    fn drop(&mut self) {
        if self.armed {
            use std::os::unix::io::AsRawFd;
            for (idx, c_name) in self.created.iter().rev() {
                unsafe {
                    libc::unlinkat(self.fds[*idx].as_raw_fd(), c_name.as_ptr(), libc::AT_REMOVEDIR);
                }
            }
        }
    }
}

#[cfg(unix)]
struct PinnedRefLockGuard {
    parent_fd: std::os::unix::io::RawFd,
    c_lock_name: std::ffi::CString,
    armed: bool,
}
#[cfg(unix)]
impl Drop for PinnedRefLockGuard {
    fn drop(&mut self) {
        if self.armed {
            unsafe {
                libc::unlinkat(self.parent_fd, self.c_lock_name.as_ptr(), 0);
            }
        }
    }
}

#[cfg(unix)]
fn create_and_pin_ref_parent_dirs(
    root_fd: std::os::unix::io::OwnedFd,
    ref_rel: &str,
    ref_name: &str,
) -> Result<PinnedRefParents> {
    use std::os::unix::io::{AsRawFd, FromRawFd, OwnedFd};
    let mut state = PinnedRefParents {
        fds: vec![root_fd],
        created: Vec::new(),
        armed: true,
    };
    let segs: Vec<&str> = ref_rel.split('/').collect();
    for seg in &segs[..segs.len().saturating_sub(1)] {
        let parent_idx = state.fds.len() - 1;
        let parent_fd = state.fds[parent_idx].as_raw_fd();
        let c_seg = std::ffi::CString::new(*seg)
            .map_err(|_| git_err("INVALID_REF", format!("NUL byte in ref {ref_name}")))?;
        let mut raw_fd = unsafe {
            libc::openat(
                parent_fd,
                c_seg.as_ptr(),
                libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC,
            )
        };
        if raw_fd < 0 {
            let e = io::Error::last_os_error();
            if e.kind() == io::ErrorKind::NotFound {
                let mk = unsafe { libc::mkdirat(parent_fd, c_seg.as_ptr(), 0o777) };
                if mk == 0 {
                    state.created.push((parent_idx, c_seg.clone()));
                } else {
                    let me = io::Error::last_os_error();
                    if me.kind() != io::ErrorKind::AlreadyExists {
                        return Err(git_err(
                            "IO_ERROR",
                            format!("cannot create ref parent {seg} for {ref_name}: {me}"),
                        ));
                    }
                }
                raw_fd = unsafe {
                    libc::openat(
                        parent_fd,
                        c_seg.as_ptr(),
                        libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC,
                    )
                };
            }
        }
        if raw_fd < 0 {
            let e = io::Error::last_os_error();
            let raw = e.raw_os_error();
            if raw == Some(libc::ENOTDIR) || raw == Some(libc::ELOOP) {
                return Err(git_err(
                    "CAS_CONFLICT",
                    format!("ref namespace conflict for {ref_name}: {seg} is not a directory"),
                ));
            }
            return Err(git_err(
                "IO_ERROR",
                format!("cannot open ref parent {seg} for {ref_name}: {e}"),
            ));
        }
        state.fds.push(unsafe { OwnedFd::from_raw_fd(raw_fd) });
    }
    Ok(state)
}

#[cfg(not(unix))]
struct CreatedDirsGuard {
    dirs: Vec<std::path::PathBuf>,
    #[cfg(windows)]
    _pinned: Vec<fs::File>,
    armed: bool,
}
#[cfg(not(unix))]
impl Drop for CreatedDirsGuard {
    fn drop(&mut self) {
        if self.armed {
            #[cfg(windows)]
            self._pinned.clear();
            for dir in self.dirs.iter().rev() {
                let _ = fs::remove_dir(dir);
            }
        }
    }
}

#[cfg(not(unix))]
fn create_ref_parent_dirs(
    git_dir: &Path,
    ref_rel: &str,
    ref_name: &str,
) -> Result<CreatedDirsGuard> {
    let mut created = CreatedDirsGuard {
        dirs: Vec::new(),
        #[cfg(windows)]
        _pinned: Vec::new(),
        armed: true,
    };
    let segs: Vec<&str> = ref_rel.split('/').collect();
    let mut cur = git_dir.to_path_buf();
    for seg in &segs[..segs.len().saturating_sub(1)] {
        cur.push(seg);
        match fs::symlink_metadata(&cur) {
            Ok(m) => {
                if m.file_type().is_symlink() || !m.is_dir() {
                    return Err(git_err(
                        "CAS_CONFLICT",
                        format!(
                            "ref namespace conflict for {ref_name}: {} is not a directory",
                            cur.display()
                        ),
                    ));
                }
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                match fs::create_dir(&cur) {
                    Ok(()) => created.dirs.push(cur.clone()),
                    Err(ce) if ce.kind() == io::ErrorKind::AlreadyExists => {
                        let m = fs::symlink_metadata(&cur).map_err(|se| {
                            git_err(
                                "IO_ERROR",
                                format!("cannot stat ref parent {}: {se}", cur.display()),
                            )
                        })?;
                        if m.file_type().is_symlink() || !m.is_dir() {
                            return Err(git_err(
                                "CAS_CONFLICT",
                                format!(
                                    "ref namespace conflict for {ref_name}: {} is not a directory",
                                    cur.display()
                                ),
                            ));
                        }
                    }
                    Err(ce) if ce.kind() == io::ErrorKind::NotADirectory => {
                        return Err(git_err(
                            "CAS_CONFLICT",
                            format!("ref namespace conflict for {ref_name}: {ce}"),
                        ));
                    }
                    Err(ce) => {
                        return Err(git_err(
                            "IO_ERROR",
                            format!("cannot create ref parent {}: {ce}", cur.display()),
                        ));
                    }
                }
            }
            Err(e) => {
                return Err(git_err(
                    "IO_ERROR",
                    format!("cannot stat ref parent {}: {e}", cur.display()),
                ));
            }
        }
        #[cfg(windows)]
        {
            let h = open_windows_pinned_dir(&cur, ref_name).map_err(|_| {
                git_err(
                    "CAS_CONFLICT",
                    format!("ref namespace conflict for {ref_name}: {} is not a real directory", cur.display()),
                )
            })?;
            created._pinned.push(h);
        }
    }
    Ok(created)
}

fn packed_ref_conflicts_bytes(other: &[u8], ref_bytes: &[u8]) -> bool {
    if other == ref_bytes {
        return true;
    }
    if other.len() > ref_bytes.len()
        && other.starts_with(ref_bytes)
        && other[ref_bytes.len()] == b'/'
    {
        return true;
    }
    if ref_bytes.len() > other.len()
        && ref_bytes.starts_with(other)
        && ref_bytes[other.len()] == b'/'
    {
        return true;
    }
    false
}

/// Verify a directory under `refs/` contains only empty subdirectories (no loose refs / files /
/// symlinks), returning `Ok(true)` if empty-only or `Ok(false)` if any non-directory entry exists.
#[cfg(not(unix))]
fn dir_has_only_empty_subdirs(dir: &Path) -> Result<bool> {
    let entries = fs::read_dir(dir).map_err(|e| {
        git_err(
            "IO_ERROR",
            format!("cannot read ref directory {}: {e}", dir.display()),
        )
    })?;
    for entry in entries {
        let entry = entry.map_err(|e| {
            git_err(
                "IO_ERROR",
                format!("cannot inspect ref directory {}: {e}", dir.display()),
            )
        })?;
        let ft = entry.file_type().map_err(|e| {
            git_err(
                "IO_ERROR",
                format!("cannot inspect ref entry {}: {e}", entry.path().display()),
            )
        })?;
        if ft.is_dir() && !ft.is_symlink() {
            if !dir_has_only_empty_subdirs(&entry.path())? {
                return Ok(false);
            }
        } else {
            return Ok(false);
        }
    }
    Ok(true)
}

#[cfg(unix)]
fn read_fresh_packed_refs_at(
    root_fd: std::os::unix::io::RawFd,
    object_hash: gix::hash::Kind,
) -> Result<Vec<(Vec<u8>, gix::hash::ObjectId)>> {
    use std::io::Read;
    use std::os::unix::io::FromRawFd;
    let c_name = std::ffi::CString::new("packed-refs").expect("static");
    let raw_fd = unsafe {
        libc::openat(
            root_fd,
            c_name.as_ptr(),
            libc::O_RDONLY | libc::O_NONBLOCK | libc::O_NOFOLLOW | libc::O_CLOEXEC,
        )
    };
    if raw_fd < 0 {
        let e = io::Error::last_os_error();
        if e.kind() == io::ErrorKind::NotFound {
            return Ok(Vec::new());
        }
        if matches!(e.raw_os_error(), Some(libc::ELOOP) | Some(libc::EISDIR)) {
            return Err(git_err("REPO_CORRUPT", "packed-refs is not a regular file"));
        }
        return Err(git_err("IO_ERROR", format!("cannot open packed-refs: {e}")));
    }
    let file = unsafe { fs::File::from_raw_fd(raw_fd) };
    let meta = file
        .metadata()
        .map_err(|e| git_err("IO_ERROR", format!("cannot fstat packed-refs: {e}")))?;
    if !meta.file_type().is_file() || meta.len() as usize > MAX_PACKED_REFS_BYTES {
        return Err(git_err("REPO_CORRUPT", "packed-refs is not a valid regular file"));
    }
    let mut bytes = Vec::with_capacity(meta.len().min(MAX_PACKED_REFS_BYTES as u64) as usize);
    file.take((MAX_PACKED_REFS_BYTES as u64) + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| git_err("IO_ERROR", format!("cannot read packed-refs: {e}")))?;
    if bytes.len() > MAX_PACKED_REFS_BYTES {
        return Err(git_err("REPO_CORRUPT", "packed-refs exceeds maximum size"));
    }
    if bytes.is_empty() {
        return Ok(Vec::new());
    }
    let buf = gix::refs::packed::Buffer::from_bytes(&bytes, object_hash)
        .map_err(|e| git_err("REPO_CORRUPT", format!("corrupt packed-refs: {e}")))?;
    let iter = buf
        .iter()
        .map_err(|e| git_err("REPO_CORRUPT", format!("cannot iterate packed-refs: {e}")))?;
    let mut out = Vec::new();
    for item in iter {
        let r = item.map_err(|e| git_err("REPO_CORRUPT", format!("malformed packed-refs entry: {e}")))?;
        out.push((AsRef::<[u8]>::as_ref(r.name.as_bstr()).to_vec(), r.target()));
    }
    Ok(out)
}

#[cfg(unix)]
fn acquire_packed_refs_lock_at(root_fd: std::os::unix::io::RawFd) -> Result<PinnedRefLockGuard> {
    let c_lock = std::ffi::CString::new("packed-refs.lock").expect("static");
    for attempt in 0..100 {
        let fd = unsafe {
            libc::openat(
                root_fd,
                c_lock.as_ptr(),
                libc::O_WRONLY | libc::O_CREAT | libc::O_EXCL | libc::O_NOFOLLOW | libc::O_CLOEXEC,
                0o666 as libc::c_uint,
            )
        };
        if fd >= 0 {
            unsafe { libc::close(fd) };
            return Ok(PinnedRefLockGuard {
                parent_fd: root_fd,
                c_lock_name: c_lock,
                armed: true,
            });
        }
        let e = io::Error::last_os_error();
        if e.kind() == io::ErrorKind::AlreadyExists {
            if attempt + 1 == 100 {
                return Err(git_err("CAS_CONFLICT", "packed-refs is locked by a concurrent writer"));
            }
            std::thread::sleep(std::time::Duration::from_millis(5));
            continue;
        }
        return Err(git_err("IO_ERROR", format!("cannot lock packed-refs: {e}")));
    }
    Err(git_err("CAS_CONFLICT", "packed-refs is locked"))
}

#[cfg(unix)]
fn dir_has_only_empty_subdirs_at(parent_fd: std::os::unix::io::RawFd, name: &std::ffi::CStr) -> Result<bool> {
    use std::os::unix::io::{AsRawFd, FromRawFd, OwnedFd};
    let raw_fd = unsafe {
        libc::openat(
            parent_fd,
            name.as_ptr(),
            libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC,
        )
    };
    if raw_fd < 0 {
        let e = io::Error::last_os_error();
        if matches!(e.raw_os_error(), Some(libc::ELOOP) | Some(libc::ENOTDIR)) {
            return Ok(false);
        }
        return Err(git_err("IO_ERROR", format!("cannot open ref dir: {e}")));
    }
    let dir_fd = unsafe { OwnedFd::from_raw_fd(raw_fd) };
    let dup_fd = unsafe { libc::fcntl(dir_fd.as_raw_fd(), libc::F_DUPFD_CLOEXEC, 0) };
    if dup_fd < 0 {
        return Err(git_err("IO_ERROR", format!("cannot dup ref dir fd: {}", io::Error::last_os_error())));
    }
    let dirp = unsafe { libc::fdopendir(dup_fd) };
    if dirp.is_null() {
        unsafe { libc::close(dup_fd) };
        return Err(git_err("IO_ERROR", format!("cannot fdopendir ref dir: {}", io::Error::last_os_error())));
    }
    let mut children: Vec<std::ffi::CString> = Vec::new();
    let mut read_err: Option<io::Error> = None;
    loop {
        clear_errno();
        let ent = unsafe { libc::readdir(dirp) };
        if ent.is_null() {
            let e = io::Error::last_os_error();
            if e.raw_os_error().unwrap_or(0) != 0 {
                read_err = Some(e);
            }
            break;
        }
        let cname = unsafe { std::ffi::CStr::from_ptr((*ent).d_name.as_ptr()) };
        let bytes = cname.to_bytes();
        if bytes != b"." && bytes != b".." {
            children.push(cname.to_owned());
        }
    }
    unsafe { libc::closedir(dirp) };
    if let Some(e) = read_err {
        return Err(git_err("IO_ERROR", format!("cannot read ref dir: {e}")));
    }
    for child in &children {
        if !dir_has_only_empty_subdirs_at(dir_fd.as_raw_fd(), child)? {
            return Ok(false);
        }
    }
    Ok(true)
}

#[cfg(unix)]
fn remove_empty_dir_tree_at(parent_fd: std::os::unix::io::RawFd, name: &std::ffi::CStr) -> Result<()> {
    use std::os::unix::io::{AsRawFd, FromRawFd, OwnedFd};
    let raw_fd = unsafe {
        libc::openat(
            parent_fd,
            name.as_ptr(),
            libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC,
        )
    };
    if raw_fd < 0 {
        return Err(git_err("CAS_CONFLICT", format!("ref directory changed during removal: {}", io::Error::last_os_error())));
    }
    let dir_fd = unsafe { OwnedFd::from_raw_fd(raw_fd) };
    let dup_fd = unsafe { libc::fcntl(dir_fd.as_raw_fd(), libc::F_DUPFD_CLOEXEC, 0) };
    if dup_fd < 0 {
        return Err(git_err("IO_ERROR", format!("cannot dup ref dir fd: {}", io::Error::last_os_error())));
    }
    let dirp = unsafe { libc::fdopendir(dup_fd) };
    if dirp.is_null() {
        unsafe { libc::close(dup_fd) };
        return Err(git_err("IO_ERROR", format!("cannot fdopendir ref dir: {}", io::Error::last_os_error())));
    }
    let mut children: Vec<std::ffi::CString> = Vec::new();
    let mut read_err: Option<io::Error> = None;
    loop {
        clear_errno();
        let ent = unsafe { libc::readdir(dirp) };
        if ent.is_null() {
            let e = io::Error::last_os_error();
            if e.raw_os_error().unwrap_or(0) != 0 {
                read_err = Some(e);
            }
            break;
        }
        let cname = unsafe { std::ffi::CStr::from_ptr((*ent).d_name.as_ptr()) };
        let bytes = cname.to_bytes();
        if bytes != b"." && bytes != b".." {
            children.push(cname.to_owned());
        }
    }
    unsafe { libc::closedir(dirp) };
    if let Some(e) = read_err {
        return Err(git_err("IO_ERROR", format!("cannot read ref dir: {e}")));
    }
    for child in &children {
        remove_empty_dir_tree_at(dir_fd.as_raw_fd(), child)?;
    }
    drop(dir_fd);
    if unsafe { libc::unlinkat(parent_fd, name.as_ptr(), libc::AT_REMOVEDIR) } != 0 {
        let e = io::Error::last_os_error();
        if matches!(e.raw_os_error(), Some(libc::ENOTEMPTY) | Some(libc::EEXIST)) {
            return Err(git_err("CAS_CONFLICT", format!("ref directory became non-empty during removal: {e}")));
        }
        return Err(git_err("IO_ERROR", format!("cannot remove empty ref directory: {e}")));
    }
    Ok(())
}

#[cfg(not(unix))]
fn collect_and_remove_empty_dir_tree(dir: &Path, removed: &mut Vec<PathBuf>) -> Result<()> {
    let entries = fs::read_dir(dir).map_err(|e| {
        git_err(
            "IO_ERROR",
            format!("cannot read empty ref directory {}: {e}", dir.display()),
        )
    })?;
    for entry in entries {
        let entry = entry.map_err(|e| {
            git_err(
                "IO_ERROR",
                format!("cannot inspect empty ref directory {}: {e}", dir.display()),
            )
        })?;
        let p = entry.path();
        collect_and_remove_empty_dir_tree(&p, removed)?;
    }
    fs::remove_dir(dir).map_err(|e| {
        git_err(
            "IO_ERROR",
            format!("cannot remove empty ref directory {}: {e}", dir.display()),
        )
    })?;
    removed.push(dir.to_path_buf());
    Ok(())
}

fn validate_full_ref_name(ref_name: &str) -> Result<gix::refs::FullName> {
    if !ref_name.starts_with("refs/") {
        return Err(git_err(
            "INVALID_REF",
            format!("ref name must start with refs/: {ref_name}"),
        ));
    }
    let full_name: gix::refs::FullName = ref_name
        .try_into()
        .map_err(|e| git_err("INVALID_REF", format!("invalid ref name {ref_name}: {e}")))?;
    let _ = std::str::from_utf8(full_name.as_bstr().as_ref())
        .map_err(|_| git_err("INVALID_REF", format!("ref name is not valid UTF-8: {ref_name}")))?;
    Ok(full_name)
}

#[cfg(not(unix))]
fn fsync_dir_best_effort(dir: &Path) {
    #[cfg(unix)]
    if let Ok(d) = fs::File::open(dir) {
        let _ = d.sync_all();
    }
    #[cfg(not(unix))]
    let _ = dir;
}

fn cas_ref_sync(
    repo: &gix::Repository,
    ref_name: &str,
    new_commit: &str,
    expected_parent: Option<&str>,
) -> Result<()> {
    use gix::refs::FullName;

    let full_name: FullName = validate_full_ref_name(ref_name)?;
    let new_id = oid_of(new_commit).map_err(|e| git_err("INVALID_OID", e.reason))?;
    let expected_oid = match expected_parent {
        Some(hex) => Some(oid_of(hex).map_err(|e| git_err("INVALID_OID", e.reason))?),
        None => None,
    };

    // Perform BOTH existing-ref CAS and creation CAS directly under Git's lockfile protocol.
    // For null-parent creation, acquire `packed-refs.lock` BEFORE `<ref>.lock` (matching Git's
    // `pack-refs --prune` lock order, R5 Major #11) and verify packed namespace BEFORE creating
    // parent directories (and roll back any created parent dirs on failure, R5 Major #16).
    let ref_bytes = full_name.as_bstr().as_ref();
    let ref_rel = std::str::from_utf8(ref_bytes)
        .map_err(|_| git_err("INVALID_REF", format!("ref name is not valid UTF-8: {ref_name}")))?;
    let git_dir = repo.git_dir();
    #[cfg(not(unix))]
    let ref_path = git_dir.join(ref_rel);

    // Pin the repository directory FIRST so packed-refs lock, packed-refs reads, loose-ref parent
    // traversal, publication, and cleanup are all bound to the EXACT same repo inode (R10 Major #3).
    #[cfg(unix)]
    let root_gitdir_fd = {
        use std::os::unix::ffi::OsStrExt;
        use std::os::unix::io::FromRawFd;
        let c_root = std::ffi::CString::new(git_dir.as_os_str().as_bytes())
            .map_err(|_| git_err("IO_ERROR", "gitdir contains NUL byte"))?;
        let fd = unsafe {
            libc::open(
                c_root.as_ptr(),
                libc::O_RDONLY | libc::O_DIRECTORY | libc::O_CLOEXEC,
            )
        };
        if fd < 0 {
            return Err(git_err(
                "IO_ERROR",
                format!("cannot pin gitdir {}: {}", git_dir.display(), io::Error::last_os_error()),
            ));
        }
        unsafe { std::os::unix::io::OwnedFd::from_raw_fd(fd) }
    };
    #[cfg(unix)]
    let root_raw_fd = {
        use std::os::unix::io::AsRawFd;
        root_gitdir_fd.as_raw_fd()
    };
    #[cfg(unix)]
    let _packed_lock = if expected_oid.is_none() {
        Some(acquire_packed_refs_lock_at(root_raw_fd)?)
    } else {
        None
    };
    #[cfg(not(unix))]
    let _packed_lock = if expected_oid.is_none() {
        Some(acquire_packed_refs_lock(git_dir)?)
    } else {
        None
    };

    if expected_oid.is_none() {
        #[cfg(unix)]
        let packed = read_fresh_packed_refs_at(root_raw_fd, repo.object_hash())?;
        #[cfg(not(unix))]
        let packed = read_fresh_packed_refs(git_dir, repo.object_hash())?;
        for (other, _) in &packed {
            if packed_ref_conflicts_bytes(other, ref_bytes) {
                return Err(git_err(
                    "CAS_CONFLICT",
                    format!(
                        "ref {ref_name} conflicts with existing packed ref {}",
                        String::from_utf8_lossy(other)
                    ),
                ));
            }
        }
    }

    let leaf_name = ref_rel
        .rsplit('/')
        .next()
        .ok_or_else(|| git_err("INVALID_REF", format!("empty ref name: {ref_name}")))?;

    #[cfg(unix)]
    let mut created_dirs = {
        use std::os::unix::io::{FromRawFd, OwnedFd};
        let dup_root = unsafe { libc::fcntl(root_raw_fd, libc::F_DUPFD_CLOEXEC, 0) };
        if dup_root < 0 {
            return Err(git_err(
                "IO_ERROR",
                format!("cannot dup gitdir fd: {}", io::Error::last_os_error()),
            ));
        }
        let dup_owned = unsafe { OwnedFd::from_raw_fd(dup_root) };
        create_and_pin_ref_parent_dirs(dup_owned, ref_rel, ref_name)?
    };
    #[cfg(unix)]
    let parent_fd = created_dirs.leaf_parent_fd();
    #[cfg(unix)]
    let c_leaf = std::ffi::CString::new(leaf_name)
        .map_err(|_| git_err("INVALID_REF", format!("NUL byte in ref {ref_name}")))?;
    #[cfg(unix)]
    let c_lock_name = std::ffi::CString::new(format!("{leaf_name}.lock"))
        .map_err(|_| git_err("INVALID_REF", format!("NUL byte in ref {ref_name}")))?;
    #[cfg(unix)]
    let (mut lock_file, mut guard) = {
        use std::os::unix::io::FromRawFd;
        let lock_fd = unsafe {
            libc::openat(
                parent_fd,
                c_lock_name.as_ptr(),
                libc::O_WRONLY | libc::O_CREAT | libc::O_EXCL | libc::O_NOFOLLOW | libc::O_CLOEXEC,
                0o666 as libc::c_uint,
            )
        };
        if lock_fd < 0 {
            let e = io::Error::last_os_error();
            if e.kind() == io::ErrorKind::AlreadyExists {
                return Err(git_err("CAS_CONFLICT", format!("ref {ref_name} is locked")));
            }
            return Err(git_err("IO_ERROR", format!("cannot lock {ref_name}: {e}")));
        }
        (
            unsafe { fs::File::from_raw_fd(lock_fd) },
            PinnedRefLockGuard {
                parent_fd,
                c_lock_name: c_lock_name.clone(),
                armed: true,
            },
        )
    };
    #[cfg(unix)]
    let loose = read_loose_ref_at_pinned_parent(parent_fd, leaf_name, &full_name, repo.object_hash())?;

    #[cfg(not(unix))]
    let mut created_dirs = create_ref_parent_dirs(git_dir, ref_rel, ref_name)?;
    #[cfg(not(unix))]
    let lock_path = git_dir.join(format!("{ref_rel}.lock"));
    #[cfg(not(unix))]
    let mut lock_file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&lock_path)
        .map_err(|e| {
            if e.kind() == io::ErrorKind::AlreadyExists {
                git_err("CAS_CONFLICT", format!("ref {ref_name} is locked"))
            } else {
                git_err("IO_ERROR", format!("cannot lock {ref_name}: {e}"))
            }
        })?;
    #[cfg(not(unix))]
    let mut guard = RefLockGuard {
        path: lock_path.clone(),
        armed: true,
    };
    #[cfg(not(unix))]
    let loose = read_loose_ref_under_lock(&ref_path, &full_name, repo.object_hash())?;
    let mut remove_empty_dir = false;
    match expected_oid {
        Some(old_id) => match loose {
            LooseRefState::Object(cur_oid) => {
                if cur_oid != old_id {
                    return Err(git_err(
                        "CAS_CONFLICT",
                        format!("ref {ref_name} is at {cur_oid} but expected {old_id}"),
                    ));
                }
            }
            LooseRefState::Symbolic => {
                return Err(git_err(
                    "CAS_CONFLICT",
                    format!("ref {ref_name} is symbolic (expected direct ref {old_id})"),
                ));
            }
            LooseRefState::Invalid => {
                return Err(git_err(
                    "CAS_CONFLICT",
                    format!("loose ref {ref_name} is invalid (expected {old_id})"),
                ));
            }
            LooseRefState::Directory => {
                // An empty loose directory left by a prior pruned child ref must not block an
                // update to a valid packed ancestor ref (R5 Major #16).
                #[cfg(unix)]
                let only_empty = dir_has_only_empty_subdirs_at(parent_fd, &c_leaf)?;
                #[cfg(not(unix))]
                let only_empty = dir_has_only_empty_subdirs(&ref_path)?;
                if !only_empty {
                    return Err(git_err(
                        "CAS_CONFLICT",
                        format!("ref {ref_name} is a directory (expected {old_id})"),
                    ));
                }
                #[cfg(unix)]
                let packed = read_fresh_packed_refs_at(root_raw_fd, repo.object_hash())?;
                #[cfg(not(unix))]
                let packed = read_fresh_packed_refs(git_dir, repo.object_hash())?;
                let found = packed
                    .iter()
                    .find(|(name, _)| name.as_slice() == ref_bytes)
                    .map(|(_, oid)| *oid);
                match found {
                    Some(cur_oid) if cur_oid == old_id => {
                        remove_empty_dir = true;
                    }
                    Some(cur_oid) => {
                        return Err(git_err(
                            "CAS_CONFLICT",
                            format!("packed ref {ref_name} is at {cur_oid} but expected {old_id}"),
                        ));
                    }
                    None => {
                        return Err(git_err(
                            "CAS_CONFLICT",
                            format!("ref {ref_name} is a directory (expected {old_id})"),
                        ));
                    }
                }
            }
            LooseRefState::Absent => {
                #[cfg(unix)]
                let packed = read_fresh_packed_refs_at(root_raw_fd, repo.object_hash())?;
                #[cfg(not(unix))]
                let packed = read_fresh_packed_refs(git_dir, repo.object_hash())?;
                let found = packed
                    .iter()
                    .find(|(name, _)| name.as_slice() == ref_bytes)
                    .map(|(_, oid)| *oid);
                match found {
                    Some(cur_oid) if cur_oid == old_id => {}
                    Some(cur_oid) => {
                        return Err(git_err(
                            "CAS_CONFLICT",
                            format!("packed ref {ref_name} is at {cur_oid} but expected {old_id}"),
                        ));
                    }
                    None => {
                        return Err(git_err(
                            "CAS_CONFLICT",
                            format!("ref {ref_name} is missing (expected {old_id})"),
                        ));
                    }
                }
            }
        },
        None => {
            match loose {
                LooseRefState::Absent => {}
                LooseRefState::Directory => {
                    #[cfg(unix)]
                    let only_empty = dir_has_only_empty_subdirs_at(parent_fd, &c_leaf)?;
                    #[cfg(not(unix))]
                    let only_empty = dir_has_only_empty_subdirs(&ref_path)?;
                    if !only_empty {
                        return Err(git_err(
                            "CAS_CONFLICT",
                            format!("ref {ref_name} conflicts with existing nested loose ref"),
                        ));
                    }
                    remove_empty_dir = true;
                }
                LooseRefState::Object(_) | LooseRefState::Symbolic | LooseRefState::Invalid => {
                    return Err(git_err(
                        "CAS_CONFLICT",
                        format!("ref {ref_name} already exists (expected absent)"),
                    ));
                }
            }
        }
    }

    // Write, flush, and fsync the lockfile BEFORE removing any pre-existing empty loose dir
    // hierarchy so ENOSPC/write failure never mutates the existing directory tree (R6 #24 & #27).
    lock_file
        .write_all(format!("{new_id}\n").as_bytes())
        .map_err(|e| git_err("IO_ERROR", format!("cannot write lock for {ref_name}: {e}")))?;
    lock_file
        .flush()
        .map_err(|e| git_err("IO_ERROR", format!("cannot flush lock for {ref_name}: {e}")))?;
    lock_file
        .sync_all()
        .map_err(|e| git_err("IO_ERROR", format!("cannot fsync lock for {ref_name}: {e}")))?;
    drop(lock_file);

    #[cfg(unix)]
    {
        if remove_empty_dir {
            remove_empty_dir_tree_at(parent_fd, &c_leaf)?;
        }
        if unsafe { libc::renameat(parent_fd, c_lock_name.as_ptr(), parent_fd, c_leaf.as_ptr()) } != 0 {
            let e = io::Error::last_os_error();
            return Err(git_err("IO_ERROR", format!("cannot publish {ref_name}: {e}")));
        }
        unsafe { libc::fsync(parent_fd) };
    }
    #[cfg(not(unix))]
    {
        let mut removed_empty_dirs: Vec<PathBuf> = Vec::new();
        if remove_empty_dir {
            if let Err(err) = collect_and_remove_empty_dir_tree(&ref_path, &mut removed_empty_dirs) {
                for d in removed_empty_dirs.iter().rev() {
                    let _ = fs::create_dir(d);
                }
                return Err(err);
            }
        }
        if let Err(e) = fs::rename(&lock_path, &ref_path) {
            for d in removed_empty_dirs.iter().rev() {
                let _ = fs::create_dir(d);
            }
            return Err(git_err("IO_ERROR", format!("cannot publish {ref_name}: {e}")));
        }
        if let Some(parent_dir) = ref_path.parent() {
            fsync_dir_best_effort(parent_dir);
        }
    }
    guard.armed = false;
    created_dirs.armed = false;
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
        let dir_meta = fs::metadata(git_path)
            .map_err(|e| git_err("IO_ERROR", format!("cannot stat {}: {e}", self.gitdir)))?;
        if !dir_meta.is_dir() {
            return Err(git_err(
                "IO_ERROR",
                format!("cannot open bare repository {}: not a directory", self.gitdir),
            ));
        }
        // Preflight `commondir`, `HEAD`, and `packed-refs` BEFORE delegating to gitoxide so a
        // FIFO at any of these metadata paths can never hang open() (R10 Plugin Major #5).
        let has_commondir = match fs::symlink_metadata(git_path.join("commondir")) {
            Ok(_) => true,
            Err(e) if e.kind() == io::ErrorKind::NotFound => false,
            Err(e) => {
                return Err(git_err(
                    "IO_ERROR",
                    format!("cannot inspect commondir for {}: {e}", self.gitdir),
                ));
            }
        };
        if has_commondir {
            return Err(git_err(
                "IO_ERROR",
                format!("split gitdir (commondir) is not supported: {}", self.gitdir),
            ));
        }
        let _ = read_regular_file_bounded(&git_path.join("HEAD"), MAX_LOOSE_REF_BYTES, "HEAD")?;
        let _ = read_regular_file_bounded(
            &git_path.join("packed-refs"),
            MAX_PACKED_REFS_BYTES,
            "packed-refs",
        )?;
        // Open the exact supplied path as-is so gitoxide never silently selects a nested `<gitdir>/.git` (R10 Major #8).
        let repo = gix::open_opts(
            git_path,
            gix::open::Options::isolated().open_path_as_is(true),
        )
        .map_err(|e| git_err("IO_ERROR", format!("gitoxide cannot open {}: {e}", self.gitdir)))?;
        if repo.git_dir() != repo.common_dir() {
            return Err(git_err(
                "IO_ERROR",
                format!("split gitdir (commondir) is not supported: {}", self.gitdir),
            ));
        }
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
        if !self.prefix.is_empty() && !is_safe_rel_path(&self.prefix) {
            return Err(git_err("INVALID_PATH", format!("unsafe prefix: {}", self.prefix)));
        }
        let local = self.repo.to_thread_local();
        let cid = oid_of(&self.commit_oid).map_err(|e| git_err("INVALID_OID", e.reason))?;
        let Some(tree_id) = subtree_oid(&local, cid, &self.prefix)? else {
            return Ok(None);
        };
        let mut out = Vec::new();
        collect_tree_entries(&local, tree_id, "", self.with_size, &mut out)?;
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
        limit: u32,
        max_walk: u32,
    ) -> Result<AsyncTask<WalkHistoryTask>> {
        Ok(AsyncTask::new(WalkHistoryTask {
            repo: self.sync_repo()?,
            from_commit,
            prefix,
            limit: limit as usize,
            max_walk: max_walk as usize,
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
            input: input.into(),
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
    pub fn validate_ref_name(&self, ref_name: String) -> Result<()> {
        let _ = validate_full_ref_name(&ref_name)?;
        Ok(())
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
    pub body: SafeBytes,
}

struct OwnedFileEntry {
    rel: String,
    body: Vec<u8>,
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
    fn from(v: CommitInput) -> Self {
        OwnedCommitInput {
            gitdir: v.gitdir,
            ref_name: v.ref_name,
            parent: v.parent,
            rel: v.rel,
            files: v.files.map(|xs| {
                xs.into_iter()
                    .map(|f| OwnedFileEntry {
                        rel: f.rel,
                        body: f.body.0,
                    })
                    .collect()
            }),
            message: v.message,
            author: v.author,
            committer: v.committer,
        }
    }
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

fn commit_sync(input: &OwnedCommitInput) -> Result<String> {
    let repo = gix::open_opts(&input.gitdir, gix::open::Options::isolated())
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
                let blob = repo
                    .write_blob(file.body.as_slice())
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
    AsyncTask::new(CommitTask { input: input.into() })
}

fn read_objects_sync(gitdir: &str, oids: &[String]) -> Result<Vec<Option<Vec<u8>>>> {
    let repo = gix::open_opts(gitdir, gix::open::Options::isolated())
        .map_err(|e| refuse(format!("gitoxide cannot open {gitdir}: {e}")))?;
    let mut out = Vec::with_capacity(oids.len());
    for hex in oids {
        let id = oid_of(hex)?;
        match repo.find_object(id) {
            Ok(mut object) => out.push(Some(std::mem::take(&mut object.data))),
            Err(_) => out.push(None),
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
