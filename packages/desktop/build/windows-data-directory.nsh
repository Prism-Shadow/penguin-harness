!ifndef BUILD_UNINSTALLER
!include "FileFunc.nsh"
Var PHDataDialog
Var PHDataEdit
Var PHDataKeep
Var PHDataOther
Var PHDataBrowse
Var PHDataValue
Var PHDataCurrent
Var PHDataInitialized
Var PHBusyDialog
Var PHBusyNextEnabled
Var PHBusyCancelEnabled
Var PHBusyBackEnabled

!macro PHDataText variable english chinese
  StrCpy ${variable} "${english}"
  StrCmp $LANGUAGE 2052 0 +2
  StrCpy ${variable} "${chinese}"
!macroend

!macro PHRunDataHelper action
  StrCpy $0 ""
  StrCpy $4 ""
  StrCpy $1 "$INSTDIR"
  StrCpy $2 "$PHDataValue"
  StrCpy $3 "${action}"
  ClearErrors
  ${If} ${UAC_IsInnerInstance}
    !insertmacro UAC_AsUser_Call Function PHDataHelper ${UAC_SYNCREGISTERS}
  ${Else}
    Call PHDataHelper
  ${EndIf}
  ${If} $0 == "timeout"
    !insertmacro PHDataText $4 "Timed out while checking the selected folder. Close any running PenguinHarness instance and try again." "检查所选目录超时。请关闭正在运行的 PenguinHarness 后重试。"
  ${ElseIf} $0 == ""
    StrCpy $0 "error"
    !insertmacro PHDataText $4 "Setup could not communicate with the Windows user session to check the data folder. Re-run Setup and try again." "安装程序未能与当前 Windows 用户会话通信以检查数据目录。请重新运行安装程序并重试。"
  ${ElseIf} $0 != "0"
  ${AndIf} $4 == ""
    !insertmacro PHDataText $4 "Setup could not verify the data folder (error: $0). Check that Windows PowerShell is available and try again." "安装程序未能校验数据目录（错误：$0）。请确认 Windows PowerShell 可用后重试。"
  ${EndIf}
!macroend

!macro PHCheckExistingDataLocation mode
  Call PHReadDataChoice
  !insertmacro PHRunDataHelper Check
  !if "${mode}" == "fatal"
    ${If} $0 != "0"
      MessageBox MB_OK|MB_ICONSTOP "$4" /SD IDOK
      SetErrorLevel 2
      Quit
    ${EndIf}
  !endif
!macroend
!macro PHDataPage
  Page custom PHShowDataPage PHLeaveDataPage
!macroend

!macro PHCommitDataDirectory
  Call PHReadDataChoice
  ${If} $PHDataValue != ""
    !insertmacro PHDataText $0 "Verifying PenguinHarness data..." "正在校验 PenguinHarness 数据…"
    DetailPrint "$0"
    !insertmacro PHRunDataHelper Apply
    ${If} $0 != "0"
      DetailPrint "$4"
      MessageBox MB_OK|MB_ICONSTOP "$4" /SD IDOK
      SetErrorLevel 2
      Quit
    ${EndIf}
  ${EndIf}
!macroend
; electron-builder adds its plugin directory before it expands customHeader.
!macro PHDataPageFunctions
; UAC_AsUser_Call pumps UI messages while waiting for the outer user process.
; Disable wizard navigation, inner page controls, and the Close button for the
; duration of interactive helper calls so clicks cannot destroy the dialog or
; re-enter UAC_AsUser_Call and deadlock on its single completion event.
Function PHWizardBusyBegin
  Exch $0
  Push $1
  StrCpy $PHWizardBusy "1"
  StrCpy $PHBusyDialog $0
  StrCpy $PHBusyNextEnabled "0"
  StrCpy $PHBusyCancelEnabled "0"
  StrCpy $PHBusyBackEnabled "0"
  ${IfNot} ${Silent}
  ${AndIf} $HWNDPARENT != 0
    GetDlgItem $0 $HWNDPARENT 1
    ${If} $0 != 0
      System::Call 'user32::IsWindowEnabled(p r0) i.r1'
      StrCpy $PHBusyNextEnabled $1
      EnableWindow $0 0
    ${EndIf}
    GetDlgItem $0 $HWNDPARENT 2
    ${If} $0 != 0
      System::Call 'user32::IsWindowEnabled(p r0) i.r1'
      StrCpy $PHBusyCancelEnabled $1
      EnableWindow $0 0
    ${EndIf}
    GetDlgItem $0 $HWNDPARENT 3
    ${If} $0 != 0
      System::Call 'user32::IsWindowEnabled(p r0) i.r1'
      StrCpy $PHBusyBackEnabled $1
      EnableWindow $0 0
    ${EndIf}
    ${If} $PHBusyDialog != 0
      EnableWindow $PHBusyDialog 0
    ${EndIf}
    StrCpy $0 $HWNDPARENT
    System::Call 'user32::GetSystemMenu(p r0, i 0) p.r0'
    ${If} $0 != 0
      System::Call 'user32::EnableMenuItem(p r0, i 0xF060, i 0x0001)'
    ${EndIf}
    System::Call 'user32::LoadCursorW(p 0, p 32514) p.r0'
    ${If} $0 != 0
      System::Call 'user32::SetCursor(p r0)'
    ${EndIf}
  ${EndIf}
  Pop $1
  Pop $0
FunctionEnd

Function PHWizardBusyEnd
  Push $0
  ${IfNot} ${Silent}
  ${AndIf} $HWNDPARENT != 0
    StrCpy $0 $HWNDPARENT
    System::Call 'user32::GetSystemMenu(p r0, i 0) p.r0'
    ${If} $0 != 0
      System::Call 'user32::EnableMenuItem(p r0, i 0xF060, i 0x0000)'
    ${EndIf}
    ${If} $PHBusyDialog != 0
      EnableWindow $PHBusyDialog 1
    ${EndIf}
    GetDlgItem $0 $HWNDPARENT 3
    ${If} $0 != 0
      EnableWindow $0 $PHBusyBackEnabled
    ${EndIf}
    GetDlgItem $0 $HWNDPARENT 2
    ${If} $0 != 0
      EnableWindow $0 $PHBusyCancelEnabled
    ${EndIf}
    GetDlgItem $0 $HWNDPARENT 1
    ${If} $0 != 0
      EnableWindow $0 $PHBusyNextEnabled
      ${If} $PHBusyNextEnabled != 0
        System::Call 'user32::SetFocus(p r0)'
      ${EndIf}
    ${EndIf}
    System::Call 'user32::LoadCursorW(p 0, p 32512) p.r0'
    ${If} $0 != 0
      System::Call 'user32::SetCursor(p r0)'
    ${EndIf}
  ${EndIf}
  StrCpy $PHBusyDialog 0
  StrCpy $PHWizardBusy ""
  Pop $0
FunctionEnd

Function PHReadDataChoice
  ${If} $PHDataInitialized != ""
    Return
  ${EndIf}
  StrCpy $PHDataInitialized 1
  ReadEnvStr $1 "USERPROFILE"
  ClearErrors
  FileOpen $0 "$1\.penguin\windows-data-location" r
  ${IfNot} ${Errors}
    FileReadUTF16LE $0 $PHDataCurrent
    FileClose $0
  ${EndIf}
  ${GetParameters} $1
  ClearErrors
  ${GetOptions} "$1" "/DATADIR=" $PHDataValue
  ${If} ${Errors}
    StrCpy $PHDataValue ""
  ${EndIf}
  ClearErrors
FunctionEnd

; Even an all-users installation copies data as the original user. Path values
; cross UAC in NSIS registers and reach PowerShell through its own environment.
Function PHDataHelper
  InitPluginsDir
  ${IfNot} ${FileExists} "$PLUGINSDIR\ph-data-setup.ps1"
    File /oname=$PLUGINSDIR\ph-data-setup.ps1 "${BUILD_RESOURCES_DIR}\windows-data\Setup.ps1"
  ${EndIf}
  ${IfNot} ${FileExists} "$PLUGINSDIR\Paths.ps1"
    File /oname=$PLUGINSDIR\Paths.ps1 "${BUILD_RESOURCES_DIR}\windows-data\Paths.ps1"
  ${EndIf}
  ${IfNot} ${FileExists} "$PLUGINSDIR\Copy.ps1"
    File /oname=$PLUGINSDIR\Copy.ps1 "${BUILD_RESOURCES_DIR}\windows-data\Copy.ps1"
  ${EndIf}
  System::Call 'kernel32::SetEnvironmentVariableW(w "PH_SETUP_PROGRAM", w r1)i'
  System::Call 'kernel32::SetEnvironmentVariableW(w "PH_SETUP_DATA", w r2)i'
  ${If} $3 == "Check"
    nsExec::ExecToStack /TIMEOUT=30000 '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -InputFormat None -ExecutionPolicy Bypass -File "$PLUGINSDIR\ph-data-setup.ps1" -Action $3'
  ${Else}
    nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -InputFormat None -ExecutionPolicy Bypass -File "$PLUGINSDIR\ph-data-setup.ps1" -Action $3'
  ${EndIf}
  Pop $0
  Pop $4
FunctionEnd

Function PHShowDataPage
  Call PHReadDataChoice
  ${If} ${isUpdated}
    Abort
  ${EndIf}
  StrCpy $PHWizardBusy ""
  !insertmacro PHDataText $0 "Data directory" "数据目录"
  !insertmacro PHDataText $1 "Choose where this Windows user stores PenguinHarness data." "选择当前 Windows 用户的 PenguinHarness 数据位置。"
  !insertmacro MUI_HEADER_TEXT "$0" "$1"
  nsDialogs::Create 1018
  Pop $PHDataDialog
  ${If} $PHDataDialog == error
    Abort
  ${EndIf}
  ${NSD_OnBack} PHDataOnBack
  !insertmacro PHDataText $0 "Keep the current location" "保留当前位置"
  ${NSD_CreateRadioButton} 0 0 100% 14u "$0"
  Pop $PHDataKeep
  ${If} $PHDataCurrent == ""
    !insertmacro PHDataText $0 "Standard server data and desktop profile folders" "当前用户原有的服务数据与桌面配置目录"
  ${Else}
    StrCpy $0 "$PHDataCurrent"
  ${EndIf}
  ${NSD_CreateLabel} 12u 17u 96% 18u "$0"
  Pop $0
  !insertmacro PHDataText $0 "Use another data directory" "选择其他数据目录"
  ${NSD_CreateRadioButton} 0 44u 100% 14u "$0"
  Pop $PHDataOther
  ${NSD_CreateDirRequest} 12u 61u 73% 14u "$PHDataValue"
  Pop $PHDataEdit
  !insertmacro PHDataText $0 "Browse..." "浏览…"
  ${NSD_CreateButton} 77% 60u 23% 16u "$0"
  Pop $PHDataBrowse
  ${NSD_OnClick} $PHDataBrowse PHBrowseDataDirectory
  ${NSD_OnClick} $PHDataKeep PHDataModeChanged
  ${NSD_OnClick} $PHDataOther PHDataModeChanged
  !insertmacro PHDataText $0 "Server data and the desktop profile will be stored in the data and desktop subfolders. Close PenguinHarness before moving. Setup verifies the copy and keeps the originals." "服务数据和桌面配置分别保存到 data 和 desktop 子目录。迁移前请退出 PenguinHarness；安装器校验副本后才会切换，并保留原件。"
  ${NSD_CreateLabel} 0 88u 100% 42u "$0"
  Pop $0
  ${If} $PHDataValue == ""
    ${NSD_Check} $PHDataKeep
  ${Else}
    ${NSD_Check} $PHDataOther
  ${EndIf}
  Call PHDataSetControls
  nsDialogs::Show
FunctionEnd

Function PHDataOnBack
  ${If} $PHWizardBusy == "1"
    Abort
  ${EndIf}
FunctionEnd

Function PHDataModeChanged
  Pop $0
  Call PHDataSetControls
FunctionEnd
Function PHDataSetControls
  ${NSD_GetState} $PHDataOther $0
  EnableWindow $PHDataEdit $0
  EnableWindow $PHDataBrowse $0
FunctionEnd
Function PHBrowseDataDirectory
  Pop $0
  ${NSD_GetText} $PHDataEdit $1
  nsDialogs::SelectFolderDialog "" "$1"
  Pop $0
  ${If} $0 != error
    StrLen $1 $0
    ${If} $1 == 3
      StrCpy $0 "$0PenguinHarnessData"
    ${EndIf}
    ${NSD_SetText} $PHDataEdit "$0"
  ${EndIf}
FunctionEnd

Function PHLeaveDataPage
  ${If} $PHWizardBusy == "1"
    Abort
  ${EndIf}
  ${NSD_GetState} $PHDataOther $0
  StrCpy $PHDataValue ""
  ${If} $0 == ${BST_CHECKED}
    ${NSD_GetText} $PHDataEdit $PHDataValue
    ${If} $PHDataValue == ""
      !insertmacro PHDataText $1 "Choose an empty data directory." "请选择一个空的数据目录。"
      MessageBox MB_OK|MB_ICONEXCLAMATION "$1"
      Abort
    ${EndIf}
    Push $PHDataDialog
    Call PHWizardBusyBegin
    !insertmacro PHRunDataHelper Check
    Call PHWizardBusyEnd
    ${If} $0 != "0"
      MessageBox MB_OK|MB_ICONEXCLAMATION "$4" /SD IDOK
      Abort
    ${EndIf}
  ${EndIf}
FunctionEnd

!macroend
!endif
