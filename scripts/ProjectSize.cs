using System;
using System.IO;
using System.Diagnostics;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Runtime.InteropServices;

namespace MultiCodex {
    public class FileSize {
        public string path, extension;
        public long bytes, files;
    }
    public class ProjectSize {
        public long bytes, files, folders, gitBytes, generatedBytes, skippedLinks, unreadable, durationMs;
        public bool partial;
        public List<FileSize> largestFiles = new List<FileSize>();
        public FileSize[] extensions;
        private Dictionary<string, FileSize> totals = new Dictionary<string, FileSize>();
        private static readonly HashSet<string> generated = new HashSet<string>(
            new [] {"node_modules", ".venv", "venv", ".cache", "dist", "build", "target", "__pycache__"},
            StringComparer.OrdinalIgnoreCase);
        private Stopwatch clock = Stopwatch.StartNew();

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct Entry {
            public uint attributes, createdLow, createdHigh, accessLow, accessHigh, writeLow, writeHigh;
            public uint high, low, reserved0, reserved1;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string name;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst=14)] public string alternate;
        }
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
        private static extern IntPtr FindFirstFileExW(string pattern, int level, out Entry data, int search, IntPtr filter, int flags);
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
        private static extern bool FindNextFileW(IntPtr handle, out Entry data);
        [DllImport("kernel32.dll")]
        private static extern bool FindClose(IntPtr handle);

        private void Visit(string dir, string prefix, string category, int depth) {
            Entry item;
            IntPtr handle = FindFirstFileExW(Path.Combine(dir, "*"), 1, out item, 0, IntPtr.Zero, 2);
            if (handle == new IntPtr(-1)) {
                if (Marshal.GetLastWin32Error() == 2) folders++;
                else { unreadable++; partial = true; }
                return;
            }
            try {
                folders++;
                do {
                    if (files >= 250000 || clock.ElapsedMilliseconds >= 120000) { partial = true; return; }
                    if (item.name == "." || item.name == "..") continue;
                    if ((item.attributes & 1024) != 0) { skippedLinks++; continue; }
                    if ((item.attributes & 16) != 0) {
                        if (depth >= 64) { partial = true; continue; }
                        string kind = category;
                        if (kind == null) {
                            if (item.name == ".git") kind = "git";
                            else if (generated.Contains(item.name)) kind = "generated";
                        }
                        Visit(Path.Combine(dir, item.name), prefix + item.name + Path.DirectorySeparatorChar, kind, depth + 1);
                        continue;
                    }
                    long size = ((long)item.high << 32) | item.low;
                    files++; bytes += size;
                    if (category == "git") gitBytes += size;
                    if (category == "generated") generatedBytes += size;
                    string ext = Path.GetExtension(item.name).ToLowerInvariant();
                    if (ext.Length == 0 || ext.Length == item.name.Length) ext = "(senza estensione)";
                    FileSize bucket;
                    if (!totals.TryGetValue(ext, out bucket)) totals[ext] = bucket = new FileSize { extension = ext };
                    bucket.bytes += size; bucket.files++;
                    if (largestFiles.Count < 5 || size > largestFiles[4].bytes) {
                        largestFiles.Add(new FileSize { path = prefix + item.name, bytes = size });
                        largestFiles.Sort((a,b) => b.bytes.CompareTo(a.bytes));
                        if (largestFiles.Count > 5) largestFiles.RemoveAt(5);
                    }
                } while (FindNextFileW(handle, out item));
                if (Marshal.GetLastWin32Error() != 18) { unreadable++; partial = true; }
            } finally { FindClose(handle); }
        }
        public static ProjectSize Read(string root) {
            var result = new ProjectSize();
            result.Visit(root, "", null, 0);
            result.extensions = result.totals.Values.OrderByDescending(e => e.bytes).Take(8).ToArray();
            result.durationMs = result.clock.ElapsedMilliseconds;
            return result;
        }
        public static Task<ProjectSize> Start(string root) {
            return Task.Factory.StartNew(() => Read(root));
        }
    }
}
