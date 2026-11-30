// Windows only. Starts a program in its own console, waits, sends it a real Ctrl+C, and returns its exit code.
//   ctrlc-helper.exe <delay-ms> <program> [args...]
// Build (windows-latest has csc, which only speaks C# 5: no =>, no $""): csc /nologo /out:ctrlc-helper.exe ctrlc-helper.cs
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class Helper
{
    const uint CREATE_NEW_CONSOLE = 0x00000010;
    const uint INFINITE = 0xFFFFFFFF;
    const uint CTRL_C_EVENT = 0;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct STARTUPINFO { public int cb; public string lpReserved, lpDesktop, lpTitle; public int x, y, xs, ys, xc, yc, fill, flags; public short show, res2; public IntPtr res2p, hin, hout, herr; }
    [StructLayout(LayoutKind.Sequential)]
    struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public uint pid, tid; }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CreateProcessW(string app, StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out uint code);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool AttachConsole(uint pid);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool FreeConsole();
    [DllImport("kernel32.dll")] static extern bool SetConsoleCtrlHandler(IntPtr handler, bool add);
    [DllImport("kernel32.dll")] static extern bool GenerateConsoleCtrlEvent(uint evt, uint group);

    static string Quote(string s) { return "\"" + s.Replace("\"", "\\\"") + "\""; }

    static int Main(string[] a)
    {
        int delay = int.Parse(a[0]);
        var cmd = new StringBuilder();
        for (int i = 1; i < a.Length; i++) cmd.Append(i > 1 ? " " : "").Append(Quote(a[i]));
        var si = new STARTUPINFO { cb = Marshal.SizeOf(typeof(STARTUPINFO)) };
        PROCESS_INFORMATION pi;
        if (!CreateProcessW(a[1], cmd, IntPtr.Zero, IntPtr.Zero, false, CREATE_NEW_CONSOLE, IntPtr.Zero, null, ref si, out pi))
        {
            Console.Error.WriteLine("CreateProcess failed: " + Marshal.GetLastWin32Error());
            return 1000;
        }
        Thread.Sleep(delay);
        // Join the child's console, ignore the event ourselves, then send Ctrl+C to everything on that console.
        FreeConsole();
        if (!AttachConsole(pi.pid)) return 1001;
        SetConsoleCtrlHandler(IntPtr.Zero, true);
        if (!GenerateConsoleCtrlEvent(CTRL_C_EVENT, 0)) return 1002;
        Thread.Sleep(200);
        FreeConsole();
        if (WaitForSingleObject(pi.hProcess, 60000) != 0) return 1003; // still running after 60 s
        uint code;
        GetExitCodeProcess(pi.hProcess, out code);
        return unchecked((int)code);
    }
}
