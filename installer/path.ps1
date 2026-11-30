# Adds or removes one folder in the user's PATH (HKCU\Environment), keeping the other entries and the
# unexpanded %VARS% as they are. Used by the installer/uninstaller (installer.nsh).
#   powershell -NoProfile -ExecutionPolicy Bypass -File path.ps1 add|remove <folder>
param([Parameter(Mandatory = $true)][ValidateSet('add', 'remove')][string]$Action, [Parameter(Mandatory = $true)][string]$Dir)
$ErrorActionPreference = 'Stop'
$norm = { param($p) $p.Trim().TrimEnd('\').ToLowerInvariant() }
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
try {
  $old = [string]$key.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
  $want = & $norm $Dir
  $keep = @($old.Split(';') | Where-Object { $_.Trim() -ne '' -and (& $norm $_) -ne $want })
  if ($Action -eq 'add') { $keep += $Dir.TrimEnd('\') }
  $new = $keep -join ';'
  if ($new -ne $old) { $key.SetValue('Path', $new, [Microsoft.Win32.RegistryValueKind]::ExpandString) }
} finally {
  $key.Close()
}
# Tell open programs (Explorer, new terminals) that the environment changed.
Add-Type -Namespace N2a -Name Native -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Auto)] public static extern System.IntPtr SendMessageTimeout(System.IntPtr h, uint m, System.UIntPtr w, string l, uint f, uint t, out System.UIntPtr r);'
$res = [UIntPtr]::Zero
[void][N2a.Native]::SendMessageTimeout([IntPtr]0xffff, 0x1a, [UIntPtr]::Zero, 'Environment', 2, 5000, [ref]$res)
