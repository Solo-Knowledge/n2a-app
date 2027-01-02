; Extra steps of the NSIS installer/uninstaller (spec 3c, 3.2 and 3.4).

!macro customUnInstall
  ; The "Khởi động n2a khi mở máy" entry (src/main/index.ts) goes with the app. Not on an update or an install over
  ; (both run this uninstaller with --updated), nor when it starts another copy, such as the portable one.
  ${ifNot} ${isUpdated}
    ReadRegStr $R0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "n2a"
    StrCpy $R1 $R0 1
    ${if} $R1 == '"'
      StrCpy $R0 $R0 "" 1
    ${endIf}
    StrLen $R1 "$INSTDIR\"
    StrCpy $R0 $R0 $R1
    ${if} $R0 == "$INSTDIR\"
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "n2a"
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "n2a"
    ${endIf}
  ${endIf}
  ; The library folder is never touched. The user settings (%APPDATA%\n2a) go only if the user says so.
  ${ifNot} ${Silent}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Xoá cả cấu hình n2a của bạn?$\n$\nThư mục thư viện (truyện, video) luôn được giữ nguyên." IDNO n2a_keep_settings
    RMDir /r "$APPDATA\n2a"
    n2a_keep_settings:
  ${endIf}
!macroend
