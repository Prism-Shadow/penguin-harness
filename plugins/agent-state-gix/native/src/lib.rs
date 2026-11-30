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

use gix::objs::Write as _;
use napi::bindgen_prelude::{AsyncTask, Buffer, FromNapiValue, ToNapiValue, TypeName, TypedArrayType, ValidateNapiValue};
use napi::{Env, Error, Result, Status, Task};
use napi_derive::napi;

/// Byte buffer copied at the N-API boundary ONLY after verifying its backing store is a private
/// (non-shared) `ArrayBuffer`, preventing UB from concurrent `SharedArrayBuffer` writes.
pub struct PrivateBytes(pub Vec<u8>);

impl TypeName for PrivateBytes {
    fn type_name() -> &'static str {
        "Buffer"
    }

    fn value_type() -> napi::ValueType {
        napi::ValueType::Object
    }
}

impl ValidateNapiValue for PrivateBytes {}

impl ToNapiValue for PrivateBytes {
    unsafe fn to_napi_value(
        env: napi::sys::napi_env,
        val: Self,
    ) -> Result<napi::sys::napi_value> {
        Buffer::to_napi_value(env, Buffer::from(val.0))
    }
}

impl FromNapiValue for PrivateBytes {
    unsafe fn from_napi_value(
        env: napi::sys::napi_env,
        napi_val: napi::sys::napi_value,
    ) -> Result<Self> {
        let mut is_typedarray = false;
        let st = napi::sys::napi_is_typedarray(env, napi_val, &mut is_typedarray);
        if st != napi::sys::Status::napi_ok || !is_typedarray {
            return Err(git_err("INVALID_PATH", "expected a Uint8Array or Buffer"));
        }
        let mut ta_type = 0;
        let mut length = 0usize;
        let mut data: *mut std::ffi::c_void = std::ptr::null_mut();
        let mut arraybuffer: napi::sys::napi_value = std::ptr::null_mut();
        let mut byte_offset = 0usize;
        let st = napi::sys::napi_get_typedarray_info(
            env,
            napi_val,
            &mut ta_type,
            &mut length,
            &mut data,
            &mut arraybuffer,
            &mut byte_offset,
        );
        if st != napi::sys::Status::napi_ok {
            return Err(git_err("INVALID_PATH", "cannot inspect buffer"));
        }
        if !matches!(
            TypedArrayType::from(ta_type),
            TypedArrayType::Uint8 | TypedArrayType::Uint8Clamped
        ) {
            return Err(git_err(
                "INVALID_PATH",
                "expected byte-oriented Uint8Array or Buffer",
            ));
        }
        // In Node/V8 N-API, napi_is_arraybuffer returns false for SharedArrayBuffer across all realms.
        let mut is_ab = false;
        let st = napi::sys::napi_is_arraybuffer(env, arraybuffer, &mut is_ab);
        if st != napi::sys::Status::napi_ok || !is_ab {
            return Err(git_err(
                "INVALID_PATH",
                "SharedArrayBuffer-backed buffers cannot be passed directly to native code",
            ));
        }
        if length == 0 {
            return Ok(PrivateBytes(Vec::new()));
        }
        if data.is_null() {
            return Err(git_err("INVALID_PATH", "buffer has null backing pointer"));
        }
        let slice = std::slice::from_raw_parts(data as *const u8, length);
        Ok(PrivateBytes(slice.to_vec()))
    }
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
            let stem = seg.split('.').next().unwrap_or("");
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

const MAX_BLOB_BYTES: u64 = 256 * 1024 * 1024;
const MAX_COMMIT_BYTES: u64 = 16 * 1024 * 1024;

#[cfg(windows)]
#[repr(C)]
struct Win32FileTime {
    low: u32,
    high: u32,
}

#[cfg(windows)]
#[repr(C)]
struct Win32ByHandleFileInformation {
    file_attributes: u32,
    creation_time: Win32FileTime,
    last_access_time: Win32FileTime,
    last_write_time: Win32FileTime,
    volume_serial_number: u32,
    file_size_high: u32,
    file_size_low: u32,
    number_of_links: u32,
    file_index_high: u32,
    file_index_low: u32,
}

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn GetFileInformationByHandle(
        h_file: *mut std::ffi::c_void,
        lp_file_information: *mut Win32ByHandleFileInformation,
    ) -> i32;
    fn GetFinalPathNameByHandleW(
        h_file: *mut std::ffi::c_void,
        lpsz_file_path: *mut u16,
        cch_file_path: u32,
        dw_flags: u32,
    ) -> u32;
}

#[cfg(windows)]
fn windows_file_id(file: &File) -> io::Result<(u32, u32, u32)> {
    use std::os::windows::io::AsRawHandle;
    let mut info = std::mem::MaybeUninit::<Win32ByHandleFileInformation>::zeroed();
    let ok = unsafe { GetFileInformationByHandle(file.as_raw_handle(), info.as_mut_ptr()) };
    if ok == 0 {
        return Err(io::Error::last_os_error());
    }
    let info = unsafe { info.assume_init() };
    Ok((info.volume_serial_number, info.file_index_high, info.file_index_low))
}

#[cfg(windows)]
fn windows_final_path(file: &File) -> io::Result<std::path::PathBuf> {
    use std::os::windows::ffi::OsStringExt;
    use std::os::windows::io::AsRawHandle;
    let handle = file.as_raw_handle();
    let mut cap: u32 = 260;
    for _ in 0..4 {
        let mut buf = vec![0u16; cap as usize];
        let written = unsafe { GetFinalPathNameByHandleW(handle, buf.as_mut_ptr(), cap, 0) };
        if written == 0 {
            return Err(io::Error::last_os_error());
        }
        if written < cap {
            return Ok(std::path::PathBuf::from(std::ffi::OsString::from_wide(
                &buf[..written as usize],
            )));
        }
        cap = written + 1;
    }
    Err(io::Error::new(io::ErrorKind::Other, "path length kept changing"))
}

enum OpenRegularErr {
    NotDir(String),
    NotRegular(String),
    Io(String),
}

fn open_regular_file_nonblock_raw(
    path: &Path,
    label: &str,
    allow_dir_as_absent: bool,
) -> std::result::Result<Option<File>, OpenRegularErr> {
    let mut opts = fs::OpenOptions::new();
    opts.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.custom_flags(libc::O_NONBLOCK | libc::O_NOFOLLOW);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
        match fs::symlink_metadata(path) {
            Ok(m) if allow_dir_as_absent && m.file_type().is_dir() => return Ok(None),
            Ok(m) if !m.file_type().is_file() => {
                return Err(OpenRegularErr::NotRegular(format!("{label} is not a regular file")));
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(e) => {
                // ERROR_PATH_NOT_FOUND (3) or ERROR_DIRECTORY (267) can occur when an ancestor is a file.
                if matches!(e.raw_os_error(), Some(267)) {
                    return Err(OpenRegularErr::NotDir(format!("ref path conflict at {label}: {e}")));
                }
                return Err(OpenRegularErr::Io(format!("cannot stat {label}: {e}")));
            }
            Ok(_) => {}
        }
        opts.custom_flags(FILE_FLAG_OPEN_REPARSE_POINT);
    }
    let file = match opts.open(path) {
        Ok(f) => f,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => {
            #[cfg(unix)]
            if allow_dir_as_absent && matches!(e.raw_os_error(), Some(libc::EISDIR)) {
                return Ok(None);
            }
            #[cfg(unix)]
            if matches!(e.raw_os_error(), Some(libc::ENOTDIR)) {
                return Err(OpenRegularErr::NotDir(format!("ref path conflict at {label}: {e}")));
            }
            #[cfg(unix)]
            if matches!(e.raw_os_error(), Some(libc::ELOOP) | Some(libc::EISDIR)) {
                return Err(OpenRegularErr::NotRegular(format!("{label} is not a regular file")));
            }
            return Err(OpenRegularErr::Io(format!("cannot open {label}: {e}")));
        }
    };
    let meta = file
        .metadata()
        .map_err(|e| OpenRegularErr::Io(format!("cannot stat {label}: {e}")))?;
    if allow_dir_as_absent && meta.file_type().is_dir() {
        return Ok(None);
    }
    if !meta.file_type().is_file() {
        return Err(OpenRegularErr::NotRegular(format!("{label} is not a regular file")));
    }
    Ok(Some(file))
}

fn map_open_err_for_ref(err: OpenRegularErr, not_dir_code: &str) -> Error {
    match err {
        OpenRegularErr::NotDir(m) => git_err(not_dir_code, m),
        OpenRegularErr::NotRegular(m) => git_err("INVALID_REF", m),
        OpenRegularErr::Io(m) => git_err("IO_ERROR", m),
    }
}

fn verify_regular_file_nonblock(
    path: &Path,
    label: &str,
    allow_dir_as_absent: bool,
) -> Result<bool> {
    open_regular_file_nonblock_raw(path, label, allow_dir_as_absent)
        .map(|f| f.is_some())
        .map_err(|e| map_open_err_for_ref(e, "INVALID_REF"))
}

fn read_regular_file_nonblock(
    path: &Path,
    label: &str,
    allow_dir_as_absent: bool,
) -> Result<Option<String>> {
    use std::io::Read;
    const MAX_REF_BYTES: u64 = 64 * 1024;
    let Some(file) = open_regular_file_nonblock_raw(path, label, allow_dir_as_absent)
        .map_err(|e| map_open_err_for_ref(e, "INVALID_REF"))?
    else {
        return Ok(None);
    };
    let mut bytes = Vec::new();
    file.take(MAX_REF_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| git_err("IO_ERROR", format!("cannot read {label}: {e}")))?;
    if (bytes.len() as u64) > MAX_REF_BYTES {
        return Err(git_err("INVALID_REF", format!("{label} exceeds maximum ref file size")));
    }
    let buf = String::from_utf8(bytes)
        .map_err(|_| git_err("INVALID_REF", format!("{label} contains invalid UTF-8")))?;
    Ok(Some(buf))
}

/// Probes whether the filesystem hosting `gitdir` treats `HEAD` and `head` as the same file.
fn probe_fs_ignore_case(gitdir: &Path) -> bool {
    let upper = gitdir.join("HEAD");
    let lower = gitdir.join("head");
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        match (fs::symlink_metadata(&upper), fs::symlink_metadata(&lower)) {
            (Ok(a), Ok(b)) => a.dev() == b.dev() && a.ino() == b.ino(),
            _ => false,
        }
    }
    #[cfg(windows)]
    {
        match (
            open_regular_file_nonblock_raw(&upper, "HEAD", false).ok().flatten(),
            open_regular_file_nonblock_raw(&lower, "head", false).ok().flatten(),
        ) {
            (Some(a), Some(b)) => match (windows_file_id(&a), windows_file_id(&b)) {
                (Ok(id_a), Ok(id_b)) => id_a == id_b,
                _ => true,
            },
            _ => false,
        }
    }
    #[cfg(not(any(unix, windows)))]
    {
        false
    }
}

fn refs_alias_ignore_case(a: &[u8], b: &[u8]) -> bool {
    if a == b || a.eq_ignore_ascii_case(b) {
        return true;
    }
    match (std::str::from_utf8(a), std::str::from_utf8(b)) {
        (Ok(sa), Ok(sb)) => sa.to_lowercase() == sb.to_lowercase() || sa.to_uppercase() == sb.to_uppercase(),
        _ => false,
    }
}

/// Streams `packed-refs` to EOF over a non-blocking regular-file handle, rejecting any
/// ancestor/descendant D/F conflict (and on case-insensitive volumes, Unicode case-aliasing refs)
/// without silently truncating large files.
fn check_packed_refs_df_conflict(
    packed_path: &Path,
    ref_name: &str,
    ignore_case: bool,
) -> Result<()> {
    use std::io::{BufRead, BufReader};
    let Some(file) = open_regular_file_nonblock_raw(packed_path, "packed-refs", false)
        .map_err(|e| map_open_err_for_ref(e, "IO_ERROR"))
        .map_err(|e| git_err("IO_ERROR", e.reason))?
    else {
        return Ok(());
    };
    let target = ref_name.as_bytes();
    let mut reader = BufReader::new(file);
    let mut raw_line = Vec::new();
    let eq_bytes = |a: &[u8], b: &[u8]| -> bool {
        if ignore_case {
            refs_alias_ignore_case(a, b)
        } else {
            a == b
        }
    };
    loop {
        raw_line.clear();
        let n = reader
            .read_until(b'\n', &mut raw_line)
            .map_err(|e| git_err("IO_ERROR", format!("cannot read packed-refs: {e}")))?;
        if n == 0 {
            break;
        }
        let line = raw_line.strip_suffix(b"\n").unwrap_or(&raw_line);
        let line = line.strip_suffix(b"\r").unwrap_or(line);
        if line.is_empty() || line[0] == b'#' || line[0] == b'^' {
            continue;
        }
        let Some(sp) = line.iter().position(|&b| b == b' ') else {
            continue;
        };
        let existing = &line[sp + 1..];
        let is_alias = ignore_case && eq_bytes(target, existing);
        let is_ancestor = target.len() > existing.len()
            && eq_bytes(&target[..existing.len()], existing)
            && target[existing.len()] == b'/';
        let is_descendant = existing.len() > target.len()
            && eq_bytes(&existing[..target.len()], target)
            && existing[target.len()] == b'/';
        if is_alias || is_ancestor || is_descendant {
            return Err(git_err(
                "CAS_CONFLICT",
                format!(
                    "ref {ref_name} conflicts with existing packed ref {}",
                    String::from_utf8_lossy(existing)
                ),
            ));
        }
    }
    Ok(())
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

fn write_blob_from_file(repo: &gix::Repository, path: &str) -> Result<gix::hash::ObjectId> {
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
        // Share only FILE_SHARE_READ (0x1) so Windows refuses both concurrent writers (preventing
        // torn reads with deferred mtime updates) and concurrent rename/unlink, and pass
        // FILE_FLAG_OPEN_REPARSE_POINT (0x0020_0000) so symlinks are never followed.
        const FILE_SHARE_READ: u32 = 0x1;
        const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
        let lmeta = fs::symlink_metadata(path)
            .map_err(|e| git_err("IO_ERROR", format!("cannot stat {path}: {e}")))?;
        if !lmeta.file_type().is_file() {
            return Err(git_err("IO_ERROR", format!("{path} is not a regular file")));
        }
        opts.share_mode(FILE_SHARE_READ)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT);
    }
    let file = opts.open(path).map_err(|e| {
        #[cfg(windows)]
        if e.raw_os_error() == Some(32) {
            return git_err("SOURCE_CHANGED", format!("{path} is open for writing: {e}"));
        }
        git_err("IO_ERROR", format!("cannot open {path}: {e}"))
    })?;
    let meta_before = file
        .metadata()
        .map_err(|e| git_err("IO_ERROR", format!("cannot stat {path}: {e}")))?;
    if !meta_before.file_type().is_file() {
        return Err(git_err("IO_ERROR", format!("{path} is not a regular file")));
    }
    let expected = meta_before.len();
    if expected > MAX_BLOB_BYTES {
        return Err(git_err(
            "IO_ERROR",
            format!("{path} ({expected} bytes) exceeds maximum blob size ({MAX_BLOB_BYTES} bytes)"),
        ));
    }
    let mtime_before = meta_before.modified().ok();
    #[cfg(windows)]
    let win_id_before = windows_file_id(&file)
        .map_err(|e| git_err("IO_ERROR", format!("cannot query file id for {path}: {e}")))?;
    #[cfg(unix)]
    let (dev_before, ino_before, ctime_before, ctime_nsec_before) = {
        use std::os::unix::fs::MetadataExt;
        (
            meta_before.dev(),
            meta_before.ino(),
            meta_before.ctime(),
            meta_before.ctime_nsec(),
        )
    };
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
    let path_after = fs::symlink_metadata(path)
        .map_err(|e| git_err("SOURCE_CHANGED", format!("{path} changed during read: {e}")))?;
    let same_identity = {
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            path_after.dev() == dev_before
                && path_after.ino() == ino_before
                && path_after.ctime() == ctime_before
                && path_after.ctime_nsec() == ctime_nsec_before
                && meta_after.ctime() == ctime_before
                && meta_after.ctime_nsec() == ctime_nsec_before
        }
        #[cfg(windows)]
        {
            use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
            const FILE_SHARE_READ: u32 = 0x1;
            const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
            const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;
            match fs::OpenOptions::new()
                .read(true)
                .share_mode(FILE_SHARE_READ)
                .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
                .open(path)
            {
                Ok(reopened) => match (reopened.metadata(), windows_file_id(&reopened)) {
                    (Ok(rm), Ok(win_id_after)) => {
                        rm.file_type().is_file()
                            && (rm.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) == 0
                            && win_id_after == win_id_before
                    }
                    _ => false,
                },
                Err(_) => false,
            }
        }
        #[cfg(not(any(unix, windows)))]
        {
            true
        }
    };
    if !path_after.file_type().is_file()
        || !same_identity
        || path_after.len() != expected
        || meta_after.len() != expected
        || path_after.modified().ok() != mtime_before
        || meta_after.modified().ok() != mtime_before
    {
        return Err(git_err("SOURCE_CHANGED", format!("{path} changed during read")));
    }
    Ok(oid)
}

struct CommitMeta {
    tree_id: gix::hash::ObjectId,
    first_parent: Option<gix::hash::ObjectId>,
    committer_time: i64,
}

fn find_commit_strict<'a>(
    repo: &'a gix::Repository,
    commit_id: gix::hash::ObjectId,
) -> Result<Option<gix::Commit<'a>>> {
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
    if hdr.size() > MAX_COMMIT_BYTES {
        return Err(git_err(
            "REPO_CORRUPT",
            format!("commit {commit_id} ({} bytes) exceeds maximum commit size", hdr.size()),
        ));
    }
    let commit = repo
        .find_object(commit_id)
        .map_err(|e| git_err("REPO_CORRUPT", format!("cannot read commit {commit_id}: {e}")))?
        .into_commit();
    commit
        .decode()
        .map_err(|e| git_err("REPO_CORRUPT", format!("commit {commit_id} malformed: {e}")))?;
    Ok(Some(commit))
}

fn read_commit_meta(
    repo: &gix::Repository,
    commit_id: gix::hash::ObjectId,
) -> Result<Option<CommitMeta>> {
    let Some(commit) = find_commit_strict(repo, commit_id)? else {
        return Ok(None);
    };
    let decoded = commit
        .decode()
        .map_err(|e| git_err("REPO_CORRUPT", format!("commit {commit_id} malformed: {e}")))?;
    let tree_id = decoded.tree();
    let first_parent = decoded.parents().next();
    let committer_time = decoded
        .committer()
        .map_err(|e| git_err("REPO_CORRUPT", format!("commit {commit_id} committer invalid: {e}")))?
        .seconds();
    Ok(Some(CommitMeta {
        tree_id,
        first_parent,
        committer_time,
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
    let head_raw = read_regular_file_nonblock(&gitdir.join("HEAD"), "HEAD", false)?
        .ok_or_else(|| git_err("INVALID_REF", format!("HEAD is missing in {}", gitdir.display())))?;
    let head_line = head_raw.trim_end_matches(|c| c == '\r' || c == '\n');
    let mut ref_name = parse_symref(head_line)
        .ok_or_else(|| git_err("INVALID_REF", format!("{} has a detached or unreadable HEAD", gitdir.display())))?
        .to_string();

    for _depth in 0..8 {
        if !ref_name.starts_with("refs/") {
            return Err(git_err("INVALID_REF", format!("invalid ref name {ref_name}")));
        }
        let full_name = gix::refs::FullName::try_from(ref_name.as_str())
            .map_err(|e| git_err("INVALID_REF", format!("invalid ref name {ref_name}: {e}")))?;
        let loose_path = gitdir.join(&ref_name);
        if let Some(content) = read_regular_file_nonblock(&loose_path, &ref_name, true)? {
            let line = content.trim_end_matches(|c| c == '\r' || c == '\n');
            if let Some(next_ref) = parse_symref(line) {
                ref_name = next_ref.to_string();
                continue;
            }
            let oid = oid_of(line)
                .map_err(|_| git_err("INVALID_REF", format!("{ref_name} in {} is not a commit id", gitdir.display())))?;
            if find_commit_strict(repo, oid)
                .map_err(|_| git_err("INVALID_REF", format!("{ref_name} does not point to a valid commit")))?
                .is_none()
            {
                return Err(git_err("INVALID_REF", format!("{ref_name} points to missing commit {oid}")));
            }
            return Ok(NativeHeadInfo {
                ref_name,
                commit: Some(oid.to_string()),
            });
        }

        // Preflight packed-refs non-blockingly so a FIFO never hangs and unrelated non-UTF-8 refs are tolerated.
        let _ = verify_regular_file_nonblock(&gitdir.join("packed-refs"), "packed-refs", false)?;
        let fresh = gix::open_opts(gitdir, gix::open::Options::isolated().open_path_as_is(true))
            .map_err(|e| git_err("IO_ERROR", format!("cannot refresh repo {}: {e}", gitdir.display())))?;
        let found = fresh
            .try_find_reference(&full_name)
            .map_err(|e| git_err("INVALID_REF", format!("cannot resolve {ref_name}: {e}")))?;
        return match found {
            None => Ok(NativeHeadInfo {
                ref_name,
                commit: None,
            }),
            Some(r) => match r.target() {
                gix::refs::TargetRef::Symbolic(sym) => {
                    ref_name = sym.as_bstr().to_string();
                    continue;
                }
                gix::refs::TargetRef::Object(id) => {
                    let oid = id.to_owned();
                    if find_commit_strict(&fresh, oid)
                        .map_err(|_| git_err("INVALID_REF", format!("{ref_name} does not point to a valid commit")))?
                        .is_none()
                    {
                        return Err(git_err("INVALID_REF", format!("{ref_name} points to missing commit {oid}")));
                    }
                    Ok(NativeHeadInfo {
                        ref_name,
                        commit: Some(oid.to_string()),
                    })
                }
            },
        };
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

const EXTRACT_LOCK_NAME: &str = ".git";

#[cfg(unix)]
struct PinnedLockGuard {
    dir_fd: std::os::unix::io::RawFd,
    armed: bool,
}
#[cfg(unix)]
impl PinnedLockGuard {
    fn release(&mut self) -> Result<()> {
        if !self.armed {
            return Ok(());
        }
        self.armed = false;
        let c_lock = std::ffi::CString::new(EXTRACT_LOCK_NAME).expect("static");
        let rc = unsafe { libc::unlinkat(self.dir_fd, c_lock.as_ptr(), 0) };
        if rc != 0 {
            let e = io::Error::last_os_error();
            if e.kind() != io::ErrorKind::NotFound {
                return Err(git_err("IO_ERROR", format!("cannot remove extraction lock: {e}")));
            }
        }
        Ok(())
    }
}
#[cfg(unix)]
impl Drop for PinnedLockGuard {
    fn drop(&mut self) {
        if self.armed {
            let c_lock = std::ffi::CString::new(EXTRACT_LOCK_NAME).expect("static");
            unsafe { libc::unlinkat(self.dir_fd, c_lock.as_ptr(), 0) };
        }
    }
}

#[cfg(windows)]
fn open_windows_pinned_dir(dir: &Path, label: &str) -> Result<File> {
    use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
    // Hold an open directory handle WITHOUT FILE_SHARE_DELETE (0x4) and with
    // FILE_FLAG_OPEN_REPARSE_POINT (0x0020_0000) so Windows forbids renaming/swapping this directory.
    const FILE_SHARE_READ_WRITE: u32 = 0x1 | 0x2;
    const FILE_FLAG_BACKUP_AND_NO_FOLLOW: u32 = 0x0200_0000 | 0x0020_0000;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;
    let f = fs::OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ_WRITE)
        .custom_flags(FILE_FLAG_BACKUP_AND_NO_FOLLOW)
        .open(dir)
        .map_err(|e| git_err("IO_ERROR", format!("cannot pin {label}: {e}")))?;
    let meta = f
        .metadata()
        .map_err(|e| git_err("IO_ERROR", format!("cannot stat {label}: {e}")))?;
    if !meta.is_dir() || (meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0 {
        return Err(git_err(
            "DEST_NOT_EMPTY",
            format!("{label} is a reparse point or not a real directory"),
        ));
    }
    Ok(f)
}

#[cfg(not(unix))]
struct PathLockGuard {
    lock_path: std::path::PathBuf,
    armed: bool,
}
#[cfg(not(unix))]
impl PathLockGuard {
    fn release(&mut self) -> Result<()> {
        if !self.armed {
            return Ok(());
        }
        self.armed = false;
        if let Err(e) = fs::remove_file(&self.lock_path) {
            if e.kind() != io::ErrorKind::NotFound {
                return Err(git_err("IO_ERROR", format!("cannot remove extraction lock: {e}")));
            }
        }
        Ok(())
    }
}
#[cfg(not(unix))]
impl Drop for PathLockGuard {
    fn drop(&mut self) {
        if self.armed {
            let _ = fs::remove_file(&self.lock_path);
        }
    }
}

#[cfg(unix)]
fn unix_dir_has_other_entries(dir_fd: std::os::unix::io::RawFd) -> Result<bool> {
    let dup = unsafe { libc::fcntl(dir_fd, libc::F_DUPFD_CLOEXEC, 0) };
    if dup < 0 {
        return Err(git_err("IO_ERROR", format!("cannot dup dest dir fd: {}", io::Error::last_os_error())));
    }
    let dirp = unsafe { libc::fdopendir(dup) };
    if dirp.is_null() {
        unsafe { libc::close(dup) };
        return Err(git_err("IO_ERROR", format!("cannot read dest dir: {}", io::Error::last_os_error())));
    }
    #[cfg(target_os = "linux")]
    let set_errno_zero = || unsafe { *libc::__errno_location() = 0 };
    #[cfg(target_os = "macos")]
    let set_errno_zero = || unsafe { *libc::__error() = 0 };
    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    let set_errno_zero = || {};

    let mut has_other = false;
    let mut read_err: Option<io::Error> = None;
    loop {
        set_errno_zero();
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
            has_other = true;
            break;
        }
    }
    unsafe { libc::closedir(dirp) };
    if let Some(e) = read_err {
        return Err(git_err("IO_ERROR", format!("cannot enumerate dest dir: {e}")));
    }
    Ok(has_other)
}

fn extract_tree_sync(
    repo: &gix::Repository,
    commit_oid: &str,
    prefix: &str,
    dest_dir: &str,
    only_paths: Option<&[String]>,
) -> Result<NativeExtractResult> {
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

    let dest = Path::new(dest_dir);

    #[cfg(unix)]
    let pinned_dest = {
        use std::os::unix::ffi::OsStrExt;
        use std::os::unix::io::{FromRawFd, OwnedFd};
        // Strip trailing '/' and '/.' lexically (without following symlinks) so `link/.` cannot bypass O_NOFOLLOW.
        let mut raw_dest = dest.as_os_str().as_bytes();
        loop {
            while raw_dest.len() > 1 && raw_dest.ends_with(b"/") {
                raw_dest = &raw_dest[..raw_dest.len() - 1];
            }
            if raw_dest.len() > 2 && raw_dest.ends_with(b"/.") {
                raw_dest = &raw_dest[..raw_dest.len() - 2];
                continue;
            }
            break;
        }
        let norm_dest = Path::new(std::ffi::OsStr::from_bytes(raw_dest));
        let c_dest = std::ffi::CString::new(raw_dest)
            .map_err(|_| git_err("INVALID_PATH", format!("{dest_dir} contains NUL")))?;
        let open_dest = || unsafe {
            libc::open(
                c_dest.as_ptr(),
                libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC,
            )
        };
        let mut fd = open_dest();
        if fd < 0 && io::Error::last_os_error().kind() == io::ErrorKind::NotFound {
            fs::create_dir_all(norm_dest)
                .map_err(|e| git_err("IO_ERROR", format!("cannot create {dest_dir}: {e}")))?;
            fd = open_dest();
        }
        if fd < 0 {
            let e = io::Error::last_os_error();
            if matches!(e.raw_os_error(), Some(libc::ELOOP) | Some(libc::ENOTDIR)) {
                return Err(git_err("DEST_NOT_EMPTY", format!("{dest_dir} exists and is not a directory")));
            }
            return Err(git_err("IO_ERROR", format!("cannot open {dest_dir}: {e}")));
        }
        unsafe { OwnedFd::from_raw_fd(fd) }
    };

    #[cfg(unix)]
    let mut lock_guard = {
        use std::os::unix::io::AsRawFd;
        let c_lock = std::ffi::CString::new(EXTRACT_LOCK_NAME).expect("static");
        let lfd = unsafe {
            libc::openat(
                pinned_dest.as_raw_fd(),
                c_lock.as_ptr(),
                libc::O_WRONLY | libc::O_CREAT | libc::O_EXCL | libc::O_NOFOLLOW | libc::O_CLOEXEC,
                0o600 as libc::c_uint,
            )
        };
        if lfd < 0 {
            let e = io::Error::last_os_error();
            if e.kind() == io::ErrorKind::AlreadyExists {
                return Err(git_err("DEST_NOT_EMPTY", format!("{dest_dir} is locked or not empty")));
            }
            return Err(git_err("IO_ERROR", format!("cannot lock {dest_dir}: {e}")));
        }
        unsafe { libc::close(lfd) };
        let guard = PinnedLockGuard {
            dir_fd: pinned_dest.as_raw_fd(),
            armed: true,
        };
        if unix_dir_has_other_entries(pinned_dest.as_raw_fd())? {
            return Err(git_err("DEST_NOT_EMPTY", format!("{dest_dir} is not empty")));
        }
        guard
    };

    #[cfg(not(unix))]
    let (dest_resolved, _dest_pin) = {
        if let Err(e) = fs::create_dir_all(dest) {
            if e.kind() != io::ErrorKind::AlreadyExists {
                return Err(git_err("IO_ERROR", format!("cannot create {dest_dir}: {e}")));
            }
        }
        #[cfg(windows)]
        {
            // Pin the requested destination with no-follow FIRST so a final-component reparse swap
            // cannot redirect canonicalization; derive the canonical path directly from that handle.
            let pin = open_windows_pinned_dir(dest, dest_dir)?;
            let resolved = windows_final_path(&pin)
                .map_err(|e| git_err("IO_ERROR", format!("cannot resolve {dest_dir}: {e}")))?;
            (resolved, pin)
        }
        #[cfg(not(windows))]
        {
            let meta = fs::symlink_metadata(dest)
                .map_err(|e| git_err("IO_ERROR", format!("cannot stat {dest_dir}: {e}")))?;
            if !meta.file_type().is_dir() {
                return Err(git_err("DEST_NOT_EMPTY", format!("{dest_dir} exists and is not a directory")));
            }
            let resolved = fs::canonicalize(dest)
                .map_err(|e| git_err("IO_ERROR", format!("cannot resolve {dest_dir}: {e}")))?;
            (resolved, ())
        }
    };

    #[cfg(not(unix))]
    let mut lock_guard = {
        let lock_path = dest_resolved.join(EXTRACT_LOCK_NAME);
        let mut lock_opts = fs::OpenOptions::new();
        lock_opts.write(true).create_new(true);
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            lock_opts.custom_flags(0x0020_0000); // FILE_FLAG_OPEN_REPARSE_POINT
        }
        let lf = lock_opts
            .open(&lock_path)
            .map_err(|e| {
                if e.kind() == io::ErrorKind::AlreadyExists {
                    git_err("DEST_NOT_EMPTY", format!("{dest_dir} is locked or not empty"))
                } else {
                    git_err("IO_ERROR", format!("cannot lock {dest_dir}: {e}"))
                }
            })?;
        drop(lf);
        let guard = PathLockGuard { lock_path, armed: true };
        for ent in fs::read_dir(&dest_resolved).map_err(|e| git_err("IO_ERROR", format!("cannot read {dest_dir}: {e}")))? {
            let ent = ent.map_err(|e| git_err("IO_ERROR", format!("cannot read {dest_dir}: {e}")))?;
            if ent.file_name() != EXTRACT_LOCK_NAME {
                return Err(git_err("DEST_NOT_EMPTY", format!("{dest_dir} is not empty")));
            }
        }
        guard
    };

    let cid = oid_of(commit_oid).map_err(|e| git_err("INVALID_OID", e.reason))?;
    let Some(root_tree) = subtree_oid(repo, cid, prefix)? else {
        return Ok(NativeExtractResult {
            files: Vec::new(),
            total_bytes: 0.0,
        });
    };

    let mut selected = Vec::new();
    collect_tree_entries(repo, root_tree, "", false, only_set.as_ref(), &mut selected)?;
    for entry in &selected {
        if !is_platform_extractable_path(&entry.rel) {
            return Err(git_err(
                "INVALID_PATH",
                format!("unsafe or unextractable tree entry path: {}", entry.rel),
            ));
        }
    }

    let mut created_dirs: HashSet<String> = HashSet::new();
    #[cfg(windows)]
    let mut _pinned_subdirs: Vec<File> = Vec::new();
    let mut files = Vec::new();
    let mut total_bytes: u64 = 0;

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
        if hdr.size() > MAX_BLOB_BYTES {
            return Err(git_err(
                "IO_ERROR",
                format!(
                    "blob {} ({} bytes) exceeds maximum blob size ({MAX_BLOB_BYTES} bytes)",
                    entry.rel,
                    hdr.size()
                ),
            ));
        }
        let blob = repo
            .find_blob(blob_id)
            .map_err(|e| git_err("REPO_CORRUPT", format!("blob {blob_id} invalid or missing: {e}")))?;

        #[cfg(unix)]
        {
            use std::os::unix::io::{AsRawFd, FromRawFd, OwnedFd};
            let parts: Vec<&str> = entry.rel.split('/').collect();
            let mut cur_owned: Option<OwnedFd> = None;
            let mut cur_fd = pinned_dest.as_raw_fd();
            let mut rel_dir = String::new();
            for seg in &parts[..parts.len() - 1] {
                if !rel_dir.is_empty() {
                    rel_dir.push('/');
                }
                rel_dir.push_str(seg);
                let c_seg = std::ffi::CString::new(*seg)
                    .map_err(|_| git_err("INVALID_PATH", format!("NUL in {}", entry.rel)))?;
                if !created_dirs.contains(&rel_dir) {
                    let mk = unsafe { libc::mkdirat(cur_fd, c_seg.as_ptr(), 0o777) };
                    if mk != 0 {
                        let e = io::Error::last_os_error();
                        if e.kind() == io::ErrorKind::AlreadyExists {
                            return Err(git_err(
                                "INVALID_PATH",
                                format!("directory path or case collision at {rel_dir}"),
                            ));
                        }
                        return Err(git_err(
                            "IO_ERROR",
                            format!("cannot create dir for {}: {e}", entry.rel),
                        ));
                    }
                    created_dirs.insert(rel_dir.clone());
                }
                let next_fd = unsafe {
                    libc::openat(
                        cur_fd,
                        c_seg.as_ptr(),
                        libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC,
                    )
                };
                if next_fd < 0 {
                    let e = io::Error::last_os_error();
                    let code = if matches!(e.raw_os_error(), Some(libc::ELOOP) | Some(libc::ENOTDIR)) {
                        "INVALID_PATH"
                    } else {
                        "IO_ERROR"
                    };
                    return Err(git_err(code, format!("cannot traverse dir for {}: {e}", entry.rel)));
                }
                cur_owned = Some(unsafe { OwnedFd::from_raw_fd(next_fd) });
                cur_fd = cur_owned.as_ref().unwrap().as_raw_fd();
            }
            let c_leaf = std::ffi::CString::new(*parts.last().unwrap())
                .map_err(|_| git_err("INVALID_PATH", format!("NUL in {}", entry.rel)))?;
            let mode: libc::c_uint = if entry.mode == "100755" { 0o777 } else { 0o666 };
            let ffd = unsafe {
                libc::openat(
                    cur_fd,
                    c_leaf.as_ptr(),
                    libc::O_WRONLY | libc::O_CREAT | libc::O_EXCL | libc::O_NOFOLLOW | libc::O_CLOEXEC,
                    mode,
                )
            };
            if ffd < 0 {
                let e = io::Error::last_os_error();
                if e.kind() == io::ErrorKind::AlreadyExists {
                    return Err(git_err("INVALID_PATH", format!("path or case collision at {}", entry.rel)));
                }
                return Err(git_err("IO_ERROR", format!("cannot create {}: {e}", entry.rel)));
            }
            let mut f = unsafe { File::from_raw_fd(ffd) };
            f.write_all(&blob.data)
                .map_err(|e| git_err("IO_ERROR", format!("cannot write {}: {e}", entry.rel)))?;
            drop(cur_owned);
        }

        #[cfg(not(unix))]
        {
            let parts: Vec<&str> = entry.rel.split('/').collect();
            let mut cur_path = dest_resolved.clone();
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
                        return Err(git_err(
                            "IO_ERROR",
                            format!("cannot create dir for {}: {e}", entry.rel),
                        ));
                    }
                    #[cfg(windows)]
                    {
                        _pinned_subdirs.push(open_windows_pinned_dir(&cur_path, &rel_dir)?);
                    }
                    created_dirs.insert(rel_dir.clone());
                }
            }
            let target = cur_path.join(parts.last().unwrap());
            let mut open_opts = fs::OpenOptions::new();
            open_opts.write(true).create_new(true);
            #[cfg(windows)]
            {
                use std::os::windows::fs::OpenOptionsExt;
                open_opts.custom_flags(0x0020_0000); // FILE_FLAG_OPEN_REPARSE_POINT
            }
            let mut f = open_opts
                .open(&target)
                .map_err(|e| {
                    if e.kind() == io::ErrorKind::AlreadyExists {
                        git_err("INVALID_PATH", format!("path or case collision at {}", entry.rel))
                    } else {
                        git_err("IO_ERROR", format!("cannot create {}: {e}", target.display()))
                    }
                })?;
            f.write_all(&blob.data)
                .map_err(|e| git_err("IO_ERROR", format!("cannot write {}: {e}", target.display())))?;
        }

        total_bytes += blob.data.len() as u64;
        files.push(entry.rel);
    }

    lock_guard.release()?;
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
    pub body: Option<PrivateBytes>,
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
                        body: f.body.map(|b| b.0),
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
            let commit = find_commit_strict(repo, pid)?
                .ok_or_else(|| git_err("PARENT_NOT_FOUND", format!("parent {hex} not found")))?;
            let tree = commit
                .tree_id()
                .map_err(|e| git_err("REPO_CORRUPT", format!("parent {hex} has no tree: {e}")))?
                .detach();
            (Some(pid), tree)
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
    let allow_replace_terminal_file = input.change_kind == "replace";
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
                    let blob_id = match (&file.file_path, &file.body) {
                        (Some(path), _) => write_blob_from_file(repo, path)?,
                        (None, Some(buf)) => {
                            if (buf.as_slice().len() as u64) > MAX_BLOB_BYTES {
                                return Err(git_err(
                                    "IO_ERROR",
                                    format!("{} exceeds maximum blob size ({MAX_BLOB_BYTES} bytes)", file.rel),
                                ));
                            }
                            repo.write_blob(buf.as_slice())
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
                    let blob_id = match (&file.file_path, &file.body) {
                        (Some(path), _) => write_blob_from_file(repo, path)?,
                        (None, Some(buf)) => {
                            if (buf.as_slice().len() as u64) > MAX_BLOB_BYTES {
                                return Err(git_err(
                                    "IO_ERROR",
                                    format!("{} exceeds maximum blob size ({MAX_BLOB_BYTES} bytes)", file.rel),
                                ));
                            }
                            repo.write_blob(buf.as_slice())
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

fn classify_gix_ref_error(err: &(dyn std::error::Error + 'static)) -> &'static str {
    // Walk the full error chain first so reflog context is never shadowed by an inner EISDIR/ENOTDIR.
    let mut cur: Option<&(dyn std::error::Error + 'static)> = Some(err);
    let mut chain = String::new();
    let mut is_reflog = false;
    let mut io_classification: Option<&'static str> = None;
    while let Some(e) = cur {
        let text = e.to_string();
        if !text.contains("reference=") {
            if text.to_ascii_lowercase().contains("reflog") {
                is_reflog = true;
            }
            chain.push_str(&text);
            chain.push('\n');
        }
        if io_classification.is_none() {
            if let Some(io_err) = e.downcast_ref::<io::Error>() {
                io_classification = Some(match io_err.kind() {
                    io::ErrorKind::AlreadyExists => "CAS_CONFLICT",
                    io::ErrorKind::PermissionDenied => "IO_ERROR",
                    _ => {
                        #[cfg(unix)]
                        if matches!(io_err.raw_os_error(), Some(libc::ENOTDIR) | Some(libc::EISDIR)) {
                            "CAS_CONFLICT"
                        } else {
                            "IO_ERROR"
                        }
                        #[cfg(not(unix))]
                        {
                            "IO_ERROR"
                        }
                    }
                });
            }
        }
        cur = e.source();
    }
    if is_reflog {
        return "IO_ERROR";
    }
    if let Some(code) = io_classification {
        return code;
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
        || lower.contains("out of date")
        || lower.contains("expected")
        || lower.contains("mismatch")
        || lower.contains("could not be acquired")
        || lower.contains("could not lock")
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
    // Require new_id to resolve to a valid commit before preparing the ref edit so GC-pruned tips
    // cannot be published silently (and capture its committer for reflog-enabled bare repos).
    let commit = find_commit_strict(repo, new_id)?
        .ok_or_else(|| git_err("REPO_CORRUPT", format!("prepared commit {new_id} is missing")))?;
    let committer = commit
        .committer()
        .map_err(|e| git_err("REPO_CORRUPT", format!("commit {new_id} has invalid committer: {e}")))?
        .to_owned()
        .map_err(|e| {
            git_err("REPO_CORRUPT", format!("commit {new_id} has invalid committer time: {e}"))
        })?;

    // Guard against a FIFO at packed-refs or the loose ref target before gix opens them blocking.
    let packed_path = repo.git_dir().join("packed-refs");
    let had_packed_before = verify_regular_file_nonblock(&packed_path, "packed-refs", false)
        .map_err(|e| git_err("IO_ERROR", e.reason))?;
    let loose_path = repo.git_dir().join(ref_name);
    let _ = open_regular_file_nonblock_raw(&loose_path, ref_name, true).map_err(|e| match e {
        OpenRegularErr::NotDir(m) => git_err("CAS_CONFLICT", m),
        OpenRegularErr::NotRegular(m) | OpenRegularErr::Io(m) => git_err("IO_ERROR", m),
    })?;

    let edit = RefEdit::update(full_name.clone(), new_id, expected, "");
    // When packed-refs already exists, gix's prepare() acquires packed-refs.lock before locking
    // the loose ref and holds both locks until commit(). When packed-refs did not exist yet,
    // acquire packed-refs.lock immediately after prepare() (Fail::Immediately) so a concurrent
    // pack-refs cannot race creation; if packed-refs appeared in the window, returning CAS_CONFLICT
    // fails safe and prompts a clean retry.
    let prepared = repo
        .refs
        .transaction()
        .prepare(vec![edit], Fail::Immediately, Fail::Immediately)
        .map_err(|e| {
            let code = classify_gix_ref_error(&e);
            git_err(code, format!("ref update refused for {ref_name}: {e}"))
        })?;
    let _packed_lock = if is_create && !had_packed_before {
        let lock = gix::lock::File::acquire_to_update_resource(
            &packed_path,
            Fail::Immediately,
            None,
            Default::default(),
        )
        .map_err(|e| {
            let code = classify_gix_ref_error(&e);
            git_err(code, format!("cannot lock packed-refs for {ref_name}: {e}"))
        })?;
        Some(lock)
    } else {
        None
    };
    if is_create {
        // Under both packed-refs.lock and loose <ref>.lock, reject an existing ref even if its target
        // already equals new_id, and stream-scan packed-refs to EOF for D/F conflicts.
        if repo
            .try_find_reference(&full_name)
            .map_err(|e| git_err("IO_ERROR", format!("cannot check {ref_name}: {e}")))?
            .is_some()
        {
            drop(prepared);
            return Err(git_err("CAS_CONFLICT", format!("ref {ref_name} already exists")));
        }
        let ignore_case = probe_fs_ignore_case(repo.git_dir());
        if let Err(err) = check_packed_refs_df_conflict(&packed_path, ref_name, ignore_case) {
            drop(prepared);
            return Err(err);
        }
    }
    let mut time_buf = gix::date::parse::TimeBuf::default();
    let committer_ref = Some(committer.to_ref(&mut time_buf));
    prepared.commit(committer_ref).map_err(|e| {
        let code = classify_gix_ref_error(&e);
        git_err(code, format!("ref commit failed for {ref_name}: {e}"))
    })?;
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
        if !verify_regular_file_nonblock(&git_path.join("HEAD"), "HEAD", false)
            .map_err(|e| git_err("IO_ERROR", format!("cannot read HEAD in {}: {}", self.gitdir, e.reason)))?
        {
            return Err(git_err(
                "IO_ERROR",
                format!("{} is not a valid git repository (missing HEAD)", self.gitdir),
            ));
        }
        let _ = verify_regular_file_nonblock(&git_path.join("config"), "config", false)
            .map_err(|e| git_err("IO_ERROR", format!("cannot read config in {}: {}", self.gitdir, e.reason)))?;
        let _ = verify_regular_file_nonblock(&git_path.join("packed-refs"), "packed-refs", false)
            .map_err(|e| git_err("IO_ERROR", format!("cannot read packed-refs in {}: {}", self.gitdir, e.reason)))?;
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
    pub body: PrivateBytes,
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
                        body: f.body.0,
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
