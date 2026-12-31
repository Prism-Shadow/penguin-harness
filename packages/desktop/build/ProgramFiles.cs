// Loaded by Windows PowerShell 5.1. Keep this source compatible with its C# 5 compiler.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

public static class PenguinProgramFiles {
    const int MissingFile = 2, MissingPath = 3, EndOfList = 18, NotEmpty = 145;
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct FindData {
        public FileAttributes Attributes;
        public System.Runtime.InteropServices.ComTypes.FILETIME Created, Accessed, Written;
        public uint SizeHigh, SizeLow, Reserved0, Reserved1;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Name;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 14)] public string ShortName;
    }
    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr FindFirstFile(string path, out FindData data);
    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool FindNextFile(IntPtr search, out FindData data);
    [DllImport("kernel32")] static extern bool FindClose(IntPtr search);
    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern int GetFileAttributes(string path);
    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool DeleteFile(string path);
    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool MoveFileEx(string from, string to, uint flags);
    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CreateDirectory(string path, IntPtr security);
    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool RemoveDirectory(string path);

    // Inspect every component, even above the program folder. A junction can be
    // retargeted between installation and removal. Only absence is a normal miss.
    static FileAttributes? Inspect(string path) {
        int attrs = GetFileAttributes(path);
        if (attrs == -1) {
            int error = Marshal.GetLastWin32Error();
            if (error == MissingFile || error == MissingPath) return null;
            throw new Win32Exception(error, path);
        }
        if (((FileAttributes)attrs & FileAttributes.ReparsePoint) != 0)
            throw new IOException("Refusing to follow a link: " + path);
        return (FileAttributes)attrs;
    }

    static string Root(string path) {
        string full = Path.GetFullPath(path).TrimEnd('\\');
        string volume = Path.GetPathRoot(full).TrimEnd('\\');
        if (full.Length <= volume.Length || full.StartsWith(@"\\?\") || full.StartsWith(@"\\.\"))
            throw new IOException("Invalid program or backup directory.");
        string parent = volume.StartsWith(@"\\") ? @"\\?\UNC\" + volume.Substring(2) : @"\\?\" + volume;
        foreach (string part in full.Substring(volume.Length + 1).Split('\\')) {
            parent += "\\" + part;
            Inspect(parent);
        }
        return parent;
    }

    static void ListFiles(string root, string prefix, List<string> result) {
        FindData entry;
        IntPtr search = FindFirstFile(root + "\\" + prefix + "*", out entry);
        if (search == new IntPtr(-1)) throw new Win32Exception(Marshal.GetLastWin32Error(), prefix);
        try {
            do {
                if (entry.Name == "." || entry.Name == "..") continue;
                if (entry.Name.IndexOf('\n') >= 0) throw new IOException("Invalid program name.");
                string relative = prefix + entry.Name;
                if ((entry.Attributes & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("Refusing to follow a link: " + relative);
                if ((entry.Attributes & FileAttributes.Directory) != 0)
                    ListFiles(root, relative + "\\", result);
                else result.Add(relative);
            } while (FindNextFile(search, out entry));
            int error = Marshal.GetLastWin32Error();
            if (error != EndOfList) throw new Win32Exception(error, prefix);
        } finally { FindClose(search); }
    }

    // Older installers ship their uninstaller separately from the app archive.
    // Accept only an exact match to the published archive's file list.
    public static string[] Installed(string program, string uninstaller, string expected) {
        var names = new List<string>();
        ListFiles(Root(program), "", names);
        if (!names.Remove(uninstaller)) return null;
        names.Sort(StringComparer.Ordinal);
        using (var sha = SHA256.Create()) {
            var digest = sha.ComputeHash(Encoding.UTF8.GetBytes(string.Join("\n", names)));
            if (!String.Equals(BitConverter.ToString(digest).Replace("-", ""), expected,
                               StringComparison.OrdinalIgnoreCase)) return null;
        }
        names.Add(uninstaller);
        return names.ToArray();
    }

    static void Move(string from, string to) {
        if (!MoveFileEx(from, to, 0)) throw new Win32Exception(Marshal.GetLastWin32Error(), from);
    }

    public static void Remove(string program, string[] files, bool update) {
        string root = Root(program);
        var folders = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var pending = new List<string>();
        foreach (string relative in files) {
            string[] parts = relative.Split('\\');
            string path = root;
            for (int i = 0; i < parts.Length; i++) {
                string part = parts[i];
                if (part == "" || part.EndsWith(".") || part.EndsWith(" ") || part.Contains(":") || part.Contains("/"))
                    throw new IOException("Invalid program inventory.");
                path += "\\" + part;
                if (i < parts.Length - 1 && !folders.Add(path)) continue;
                FileAttributes? attrs = Inspect(path);
                if (attrs == null) break;
                if (i == parts.Length - 1) {
                    if ((attrs & FileAttributes.Directory) != 0) throw new IOException("Expected a file: " + path);
                    pending.Add(path);
                }
            }
        }

        if (update) {
            Stage(root, pending);
        } else {
            foreach (string file in pending) Delete(file);
        }

        var paths = new List<string>(folders);
        paths.Sort((a, b) => b.Length.CompareTo(a.Length));
        foreach (string folder in paths) {
            if (RemoveDirectory(folder)) continue;
            int error = Marshal.GetLastWin32Error();
            if (error != MissingFile && error != MissingPath && error != NotEmpty)
                Console.Error.WriteLine(new Win32Exception(error, folder));
        }
    }

    static void Delete(string path) {
        if (!DeleteFile(path)) throw new Win32Exception(Marshal.GetLastWin32Error(), path);
    }

    // Same-volume renames only. A cross-volume copy can succeed while leaving
    // its source locked in place. Never let NSIS sweep an unrestored backup
    // when it cleans up its own temporary directory after an error.
    static void Stage(string root, List<string> files) {
        if (files.Count == 0) return;
        string backup = root + @"\.penguin-update-" + Guid.NewGuid().ToString("N");
        if (!CreateDirectory(backup, IntPtr.Zero))
            throw new Win32Exception(Marshal.GetLastWin32Error(), backup);
        int moved = 0;
        try {
            for (; moved < files.Count; moved++) Move(files[moved], backup + "\\" + moved);
        } catch (Win32Exception failure) {
            var errors = new List<Exception> { failure };
            while (moved > 0) {
                moved--;
                try { Move(backup + "\\" + moved, files[moved]); }
                catch (Win32Exception error) { errors.Add(error); }
            }
            RemoveDirectory(backup); // Only an empty directory can be removed.
            throw new AggregateException("Could not move program files. Backup: " + backup, errors);
        }
        // Once removal has committed there is no complete installation to
        // restore. A scanner holding a backup open must not abort replacement.
        for (int i = 0; i < moved; i++) {
            try { Delete(backup + "\\" + i); }
            catch (Win32Exception error) { Console.Error.WriteLine(error); }
        }
        if (!RemoveDirectory(backup)) Console.Error.WriteLine(new Win32Exception(Marshal.GetLastWin32Error(), backup));
    }
}
