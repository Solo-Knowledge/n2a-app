; Extra steps of the NSIS installer/uninstaller (spec 3c, 3.2 and 3.4).
; path.ps1 is copied to $INSTDIR\resources by extraResources.

!macro customInstall
  ; bin\ (the console launcher) goes into the user's PATH. The app's own n2a.exe stays out of it.
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\resources\path.ps1" add "$INSTDIR\bin"'
  Pop $0
!macroend

!macro customUnInstall
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\resources\path.ps1" remove "$INSTDIR\bin"'
  Pop $0
  ; The library folder is never touched. The user settings (%APPDATA%\n2a) go only if the user says so.
  ${ifNot} ${Silent}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Xoá cả cấu hình n2a của bạn?$\n$\nThư mục thư viện (truyện, video) luôn được giữ nguyên." IDNO n2a_keep_settings
    RMDir /r "$APPDATA\n2a"
    n2a_keep_settings:
  ${endIf}
!macroend
