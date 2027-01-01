; 解除安裝時，一併移除 swing-radar:// 連結的登記（程式每次啟動時會自己登記）
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Classes\swing-radar"
  ${endIf}
!macroend
