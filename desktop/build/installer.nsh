; The rendrr:// link (a login in the browser comes back to the app through it): registered when Rendrr is installed,
; so it works before the app is first opened, and removed when it is uninstalled, so it never points at an app that is
; gone. The same entry the app writes itself on start (app.setAsDefaultProtocolClient). An update uninstalls the old
; version first, then installs again: the link is written again after.
!macro customInstall
  WriteRegStr HKCU "Software\Classes\rendrr" "" "URL:rendrr"
  WriteRegStr HKCU "Software\Classes\rendrr" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\rendrr\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Classes\rendrr\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\rendrr"
!macroend
