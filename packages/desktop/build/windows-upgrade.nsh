; Installer only. Called after electron-builder's normal app shutdown check.
; Only replace the registered copy in the selected install mode. Let the
; installed uninstaller handle all other versions, layouts and inventories.
!macro PHUpgradeRegisteredProgram
  ReadRegDWORD $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" ProgramFileInventory
  StrCmp $0 1 0 phDefaultUpgrade
  ReadRegStr $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
  StrCmpS $0 "$INSTDIR" 0 phDefaultUpgrade
  ReadRegStr $0 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
  StrCpy $1 "/currentuser"
  StrCmp $installMode "all" 0 +2
  StrCpy $1 "/allusers"
  StrCmpS $0 '"$INSTDIR\${UNINSTALL_FILENAME}" $1' 0 phDefaultUpgrade
  !ifdef UNINSTALL_REGISTRY_KEY_2
    ReadRegStr $0 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY_2}" UninstallString
    StrCmp $0 "" 0 phDefaultUpgrade
  !endif

  ; SHA-256 over the ordinal-sorted file names in the official Windows x64
  ; app-64.7z, separated by LF (UTF-8, backslashes, no BOM or trailing LF).
  ReadRegStr $0 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
  ${If} $0 == "0.2.21"
    StrCpy $1 "840fba1e8b594e65f0f614a8dec3585f8066e3c5785f02be4eb446402f35e941"
  ${ElseIf} $0 == "0.2.22"
    StrCpy $1 "8139c6521544905e9e3d5d942ffdbe077826b8a0ed89698a0a4db9f7af82f5f6"
  ${ElseIf} $0 == "0.2.23"
    StrCpy $1 "43fa2ea7e3d3456b1705f486bba74bf3cf834e18e463506e3f41a4386d41ed52"
  ${Else}
    Goto phDefaultUpgrade
  ${EndIf}

  InitPluginsDir
  File /oname=$PLUGINSDIR\ProgramFiles.cs "${BUILD_RESOURCES_DIR}\ProgramFiles.cs"
  File /oname=$PLUGINSDIR\remove-program.ps1 "${BUILD_RESOURCES_DIR}\windows-remove-program.ps1"
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\remove-program.ps1" -ProgramDirectory "$INSTDIR" -ExpectedHash "$1" -Uninstaller "${UNINSTALL_FILENAME}" -Update'
  Pop $0
  StrCmp $0 10 phDefaultUpgrade
  ${If} $0 != 0
    !insertmacro PHRemovalError
  ${EndIf}
  ; The previous uninstaller was itself moved into the backup. Clear its
  ; command only after success, so uninstallOldVersion does not try to run
  ; a missing file. registryAddInstallInfo writes the new command.
  DeleteRegValue SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
phDefaultUpgrade:
  ClearErrors
!macroend
