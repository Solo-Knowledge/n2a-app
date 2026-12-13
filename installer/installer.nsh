; Extra steps of the NSIS installer/uninstaller (spec 3c, 3.2 and 3.4).

!macro customUnInstall
  ; The library folder is never touched. The user settings (%APPDATA%\n2a) go only if the user says so.
  ${ifNot} ${Silent}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Xoá cả cấu hình n2a của bạn?$\n$\nThư mục thư viện (truyện, video) luôn được giữ nguyên." IDNO n2a_keep_settings
    RMDir /r "$APPDATA\n2a"
    n2a_keep_settings:
  ${endIf}
!macroend
