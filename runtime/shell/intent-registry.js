// Intent vocabulary registry + validation (tok-ui
// 0.99.6): pure JS, ES5. The intent vocabulary is the
// real shell API -- hosts switch on intent.type -- so
// before any 1.0 freeze it needs one stated registry:
// every core shell intent, its owner model, required
// fields (with kinds), optional fields, and the host
// method the host adapter routes it to (or null: the
// host's onIntent catch-all / informational only).
//
// Scope: CORE (35 types, strict field kinds) plus,
// since 0.99.10, every app-model intent (775 types:
// owner + observed fields as optional/any -- the
// type and owner are the freeze surface, app field
// kinds stay the owning model's contract). The
// module-level default registry is complete (810
// types incl. the 2 prelude actions);
// createIntentRegistry() is an isolated core-only
// instance, completed by registerAppIntents(reg).
// Completeness is machine-checked, not asserted:
// auditSources({file: source}) scans the model
// sources (comment lines stripped, listener-event
// literals excluded by name, dynamic families
// expanded from DYNAMIC) and reports unregistered /
// stale / owner-mismatch by type. A new intent in a
// model that is not registered here fails that
// audit in the shell test suite.
//
// Rules (the proposed 1.x freeze shape, not yet a
// promise): new types are additive; re-registering a
// type with the same definition is idempotent, with a
// different definition is refused (a rename/removal
// is a 2.0 act); extra fields on an intent are
// reported, not fatal (additive fields); unknown
// types fail validation unless the caller opts into
// forward compatibility with {allowUnknown:true},
// mirroring host.onIntent. Validation never throws.
var IntentRegistry = (function () {
  var TYPE_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var KINDS = { string: 1, number: 1, boolean: 1,
    array: 1, object: 1, any: 1 };
  // [type, owner, hostMethod|null, required, optional]
  // required/optional: {field: kind}
  var CORE = [
    ["apply-rect", "shell-controller", "applyRect",
      { id: "string", rect: "object" }, {}],
    ["window-tile", "workspaces", "applyRect",
      { id: "string", zone: "string", rect: "object" },
      { restoreRect: "object" }],
    ["window-untile", "workspaces", null,
      { id: "string", rect: "object" }, {}],
    ["workspace-switch", "workspaces", null,
      { from: "number", to: "number" },
      { name: "string" }],
    ["window-move-workspace", "workspaces", null,
      { id: "string", from: "number", to: "number" },
      { followed: "boolean" }],
    ["workspace-visibility", "shell-controller",
      "setVisibility",
      { active: "number", visible: "array",
        hidden: "array" }, {}],
    ["window-open", "shell-controller", null,
      { id: "string", rect: "object" }, {}],
    ["window-close", "shell-controller", null,
      { id: "string" }, {}],
    ["focus-window", "window-switcher", "focusWindow",
      { id: "string" }, { restore: "boolean" }],
    ["switch-cancel", "window-switcher", null,
      { id: "string" }, {}],
    ["dock-click", "dock", "dockClick",
      { app: "string", id: "string",
        dispatchId: "string" }, { source: "string" }],
    ["dock-pointer", "shell-controller", null,
      { x: "number", y: "number" }, {}],
    ["dock-pin", "shell-controller", "setDockPinned",
      { pinned: "boolean" }, {}],
    ["dock-show", "shell-controller", null, {},
      { reason: "string" }],
    ["dock-hide", "shell-controller", null, {},
      { reason: "string" }],
    ["dnd", "shell-controller", "setDnd",
      { dnd: "boolean" }, {}],
    ["notification-action", "notifications",
      "notificationAction",
      { id: "string", app: "string",
        actionId: "string" }, {}],
    ["notification-dismiss", "shell-controller", null,
      { id: "string" }, {}],
    ["notification-pushed", "shell-controller", null,
      { id: "string" }, {}],
    ["notifications-expired", "shell-controller", null,
      { ids: "array" }, {}],
    ["capture", "screenshot", null,
      { mode: "string", rect: "object",
        delayMs: "number" }, {}],
    ["control-press", "wm", null,
      { id: "string", zone: "string" }, {}],
    ["control", "wm", null,
      { id: "string", zone: "string" }, {}],
    ["control-cancel", "wm", null,
      { id: "string", zone: "string" }, {}],
    ["body-press", "wm", null, { id: "string" }, {}],
    ["drag-start", "wm", null, { id: "string" }, {}],
    ["drag", "wm", null,
      { id: "string", rect: "object" },
      { preview: "any" }],
    ["drag-end", "wm", null,
      { id: "string", rect: "object" }, {}],
    ["resize-start", "wm", null,
      { id: "string", edge: "string" }, {}],
    ["resize", "wm", null,
      { id: "string", rect: "object" }, {}],
    ["resize-end", "wm", null,
      { id: "string", rect: "object" }, {}],
    ["snap", "wm", null,
      { id: "string", side: "string",
        rect: "object" }, {}],
    ["toggle-maximize", "wm", null, { id: "string" },
      { maximized: "boolean" }],
    // Prelude shell actions (queued host actions, not
    // model intents; same vocabulary discipline).
    ["publish-dock", "prelude", null,
      { app: "string", icons: "array" }, {}],
    ["unpublish-dock", "prelude", null,
      { app: "string" }, {}]
  ];

  // App-model intents (0.99.10; input adapters
  // 0.99.21-0.99.24; UI models 0.99.25-0.99.99):
  // [type, owner,
  // observed-fields-csv]. Generated from the model
  // sources and kept honest by auditSources(); do
  // not hand-edit without running that audit.
  var APP = [
    ["magnifier-settings", "a11y-assist", "magnifier"],
    ["reader-navigate", "a11y-assist", "direction,from"],
    ["reader-pause", "a11y-assist", "utteranceId,id"],
    ["reader-resume", "a11y-assist", "utteranceId,id"],
    ["reader-settings", "a11y-assist", "reader"],
    ["reader-speak", "a11y-assist", "utteranceId,text,priority,voice,lang,rate,pitch,volume,punctuation"],
    ["reader-stop", "a11y-assist", "utteranceId,reason"],
    ["animation-cancelled", "animation-timeline", "reason,atMs"],
    ["animation-finished", "animation-timeline", "positionMs,reducedMotion,atMs"],
    ["animation-frame", "animation-timeline", "positionMs,values,atMs"],
    ["animation-looped", "animation-timeline", "cycle,positionMs,atMs"],
    ["launch", "apps", "name,title,via"],
    ["navigate", "apps", "path"],
    ["open-file", "apps", "path,name"],
    ["run", "apps", "command,argv"],
    ["audio-export", "audio-editor", "format,title,sampleRate,channels,bitDepth,fromMs,toMs,durationMs,tracks,clips,mixPeakPermille"],
    ["audio-pause", "audio-editor", "playheadMs"],
    ["audio-play", "audio-editor", "playheadMs,inMs,outMs,loop"],
    ["audio-record", "audio-editor", "trackId,atMs,sampleRate,channels"],
    ["audio-record-cancel", "audio-editor", ""],
    ["audio-save", "audio-editor", "title,tracks,clips,durationMs,atMs"],
    ["backup-cancel", "backup-sync", "runId,jobId"],
    ["backup-pause", "backup-sync", "runId,jobId"],
    ["backup-prune", "backup-sync", "jobId,snapshotIds,reclaimBytes"],
    ["backup-restore", "backup-sync", "snapshotId,jobId,destination,targetPath,paths,policy,verify"],
    ["backup-resume", "backup-sync", "runId,jobId"],
    ["backup-run", "backup-sync", "runId,jobId,mode,sources,destination,include,exclude,encrypted,compression,verify,bandwidthKbps"],
    ["backup-verify", "backup-sync", "snapshotId,jobId,checksum"],
    ["sync-resolve-conflict", "backup-sync", "conflictId,jobId,path,resolution"],
    ["bluetooth-connect", "bluetooth-devices", "address"],
    ["bluetooth-disconnect", "bluetooth-devices", "address"],
    ["bluetooth-forget", "bluetooth-devices", "address"],
    ["bluetooth-pair", "bluetooth-devices", "address"],
    ["bluetooth-pair-confirm", "bluetooth-devices", "address,accept"],
    ["bluetooth-power", "bluetooth-devices", "adapterId,powered"],
    ["bluetooth-preference", "bluetooth-devices", "address,alias,trusted,blocked,autoConnect"],
    ["bluetooth-scan", "bluetooth-devices", "adapterId,timeoutMs"],
    ["bluetooth-scan-stop", "bluetooth-devices", "adapterId"],
    ["bluetooth-settings", "bluetooth-devices", "settings"],
    ["browser-navigate", "browser", "tabId,url,kind,private"],
    ["browser-stop", "browser", "tabId"],
    ["reminder", "calendar", "id,title,location,startMs,remindBeforeMs,fireAtMs,snoozed"],
    ["camera-capture", "camera-capture", "id,mode,deviceId,settings,focus,atMs"],
    ["camera-delete-capture", "camera-capture", "id,uri"],
    ["camera-focus", "camera-capture", "deviceId,x,y,exposure"],
    ["camera-open", "camera-capture", "deviceId,mode,settings"],
    ["camera-permission-request", "camera-capture", ""],
    ["camera-record-pause", "camera-capture", "id"],
    ["camera-record-resume", "camera-capture", "id"],
    ["camera-record-start", "camera-capture", "id,deviceId,settings,maxDurationMs,atMs"],
    ["camera-record-stop", "camera-capture", "id,durationMs,atMs"],
    ["camera-torch", "camera-capture", "on,deviceId"],
    ["camera-zoom", "camera-capture", "zoom,deviceId"],
    ["chart-crosshair", "chart-graph", "x,points,atMs"],
    ["chart-render", "chart-graph", "kind,seriesCount,pointCount,xDomain,yDomain,atMs"],
    ["chart-selection", "chart-graph", "series,index,x,y,atMs"],
    ["chart-series-visibility", "chart-graph", "series,visible,atMs"],
    ["chart-zoom", "chart-graph", "xMin,xMax,yMin,yMax,atMs"],
    ["chat-block", "chat-feed", "handle"],
    ["chat-channel-create", "chat-feed", "channelId,name,kind"],
    ["chat-delete", "chat-feed", "postId"],
    ["chat-edit", "chat-feed", "postId,text"],
    ["chat-join", "chat-feed", "channelId"],
    ["chat-leave", "chat-feed", "channelId,handle"],
    ["chat-like", "chat-feed", "postId,liked"],
    ["chat-presence", "chat-feed", "status"],
    ["chat-react", "chat-feed", "postId,kind,reacted"],
    ["chat-remove-member", "chat-feed", "channelId,handle"],
    ["chat-report", "chat-feed", "postId,reason"],
    ["chat-save", "chat-feed", "channels,posts,atMs"],
    ["chat-send", "chat-feed", "postId,channelId,text,attachments,replyTo,retry"],
    ["chat-typing", "chat-feed", "channelId"],
    ["chat-unblock", "chat-feed", "handle"],
    ["chat-vote", "chat-feed", "postId,option"],
    ["clipboard-paste", "clipboard", "id,text"],
    ["code-format", "code-editor", "fileId,path,language,tabSize"],
    ["code-goto-definition", "code-editor", "fileId,path,symbol,line,col"],
    ["code-save", "code-editor", "files,atMs"],
    ["message-send", "contacts-messages", "threadId,messageId,to,body"],
    ["color-change", "color-picker", "phase,color,hex,format,atMs"],
    ["color-eyedropper", "color-picker", "phase,hex,atMs"],
    ["color-invalid", "color-picker", "code,input,atMs"],
    ["color-open", "color-picker", "open,atMs"],
    ["color-swatch", "color-picker", "action,hex,count,atMs"],
    ["data-grid-activate", "data-grid", "id,index,atMs"],
    ["data-grid-columns", "data-grid", "columns,frozenColumns,atMs"],
    ["data-grid-fetch", "data-grid", "start,end,total,sort,query,filters,atMs"],
    ["data-grid-selection", "data-grid", "selected,cursor,atMs"],
    ["data-grid-sort", "data-grid", "sort,atMs"],
    ["data-grid-window", "data-grid", "start,end,count,offsetY,totalHeight,spacerBottom,rowIds,atMs"],
    ["date-time-change", "date-time-picker", "value,iso,mode,atMs"],
    ["date-time-invalid", "date-time-picker", "code,input,atMs"],
    ["date-time-open", "date-time-picker", "open,atMs"],
    ["date-time-range", "date-time-picker", "start,end,nights,atMs"],
    ["date-time-view", "date-time-picker", "year,month,atMs"],
    ["dialog-blocked", "dialog-modal", "id,via,atMs"],
    ["dialog-close", "dialog-modal", "id,kind,reason,buttonId,depth,returnFocusId,atMs"],
    ["dialog-invalid", "dialog-modal", "code,input,atMs"],
    ["dialog-open", "dialog-modal", "id,kind,modal,dismissible,depth,focusId,returnFocusId,atMs"],
    ["dialog-submit", "dialog-modal", "id,kind,values,credentialFields,atMs"],
    ["db-export", "database-table", "format,database,table,name,rows"],
    ["db-query", "database-table", "database,sql"],
    ["db-save", "database-table", "database,tables,rows,atMs"],
    ["display-apply", "display-monitors", "layout,reason"],
    ["display-brightness", "display-monitors", "id,brightnessPct"],
    ["display-night-light", "display-monitors", "settings"],
    ["document-export", "document-editor", "format,title,content"],
    ["document-save", "document-editor", "title,blocks,words,atMs"],
    ["drawing-export", "drawing-paint", "format,title,canvas,elements"],
    ["drawing-save", "drawing-paint", "title,layers,elements,atMs"],
    ["ebook-close", "ebook-library", "id"],
    ["ebook-delete", "ebook-library", "id,isbn"],
    ["ebook-download", "ebook-library", "id,isbn,format"],
    ["ebook-open", "ebook-library", "id,page,format,settings"],
    ["ebook-typography", "ebook-library", "settings"],
    ["emoji-favorite", "emoji-symbol-picker", "id,favorite,count,atMs"],
    ["emoji-filter", "emoji-symbol-picker", "query,category,tone,count,atMs"],
    ["emoji-insert", "emoji-symbol-picker", "id,glyph,name,category,tone,codepoints,atMs"],
    ["emoji-invalid", "emoji-symbol-picker", "code,input,atMs"],
    ["emoji-open", "emoji-symbol-picker", "open,atMs"],
    ["file-copy", "file-manager", "from,to,sourceDir,destDir,policy,items,conflicts,destListingStale"],
    ["file-list", "file-manager", "pane,tabId,path,requestId"],
    ["file-move", "file-manager", "from,to,sourceDir,destDir,policy,items,conflicts,destListingStale"],
    ["file-new-folder", "file-manager", "pane,dir,path,name"],
    ["file-open", "file-manager", "pane,path,name,kind,mime"],
    ["file-preview", "file-manager", "pane,path,name,kind,mime,sizeBytes"],
    ["file-properties", "file-manager", "pane,path"],
    ["file-rename", "file-manager", "pane,src,dst,name,newName"],
    ["file-trash", "file-manager", "pane,dir,items"],
    ["file-op", "files-ops", "id,op,items"],
    ["file-op-cancel", "files-ops", "id"],
    ["finance-due", "finance-budget", "recurringId,name,kind,amountCents,dueMs,lateMs"],
    ["finance-sync", "finance-budget", "atMs,accountIds"],
    ["font-change", "font-picker", "familyId,family,available,resolvedFamily,size,unit,weight,style,lineHeight,align,atMs"],
    ["font-favorite", "font-picker", "id,favorite,count,atMs"],
    ["font-invalid", "font-picker", "code,input,atMs"],
    ["font-library", "font-picker", "action,id,count,atMs"],
    ["font-open", "font-picker", "open,atMs"],
    ["form-check-request", "form-wizard", "field,check,value,atMs"],
    ["form-invalid", "form-wizard", "step,fields,firstField,atMs"],
    ["form-reset", "form-wizard", "atMs"],
    ["form-step", "form-wizard", "from,to,stepIndex,stepCount,atMs"],
    ["form-submit", "form-wizard", "values,credentialSetup,steps,atMs"],
    ["gallery-edit", "gallery", "id,uri,action,rotation"],
    ["gallery-open", "gallery", "id,uri"],
    ["gallery-trash", "gallery", "ids,uris"],
    ["gamepad-action", "gamepad-navigation", "padId,button,action,focusId,atMs"],
    ["gamepad-activate", "gamepad-navigation", "padId,button,focusId,atMs"],
    ["gamepad-back", "gamepad-navigation", "padId,button,focusId,atMs"],
    ["gamepad-navigate", "gamepad-navigation", "padId,direction,source,repeated,focusId,atMs"],
    ["gamepad-rumble", "gamepad-navigation", "padId,durationMs,intensity"],
    ["game-achievement-unlocked", "games-library", "gameId,id,title,points"],
    ["game-install", "games-library", "id,fromVersion,toVersion,sizeBytes"],
    ["game-launch", "games-library", "id,version,atMs"],
    ["game-save-sync", "games-library", "gameIds,atMs"],
    ["game-uninstall", "games-library", "id,keepSaves"],
    ["game-update", "games-library", "id,fromVersion,toVersion,sizeBytes"],
    ["gesture-cancel", "gesture-touch", "gesture,reason,x,y,size,atMs"],
    ["gesture-double-tap", "gesture-touch", "gesture,x,y,atMs"],
    ["gesture-long-press", "gesture-touch", "gesture,x,y,heldMs,atMs"],
    ["gesture-pan", "gesture-touch", "gesture,phase,x,y,dx,dy,atMs"],
    ["gesture-pinch", "gesture-touch", "gesture,scale,centerX,centerY,atMs"],
    ["gesture-rotate", "gesture-touch", "gesture,degrees,centerX,centerY,atMs"],
    ["gesture-swipe", "gesture-touch", "gesture,direction,distancePx,velocityPxPerMs,x,y,atMs"],
    ["gesture-tap", "gesture-touch", "gesture,x,y,atMs"],
    ["health-sync", "health-activity", "atMs,sinceMs"],
    ["icon-change", "icon-picker", "size,style,variant,selectedId,atMs"],
    ["icon-favorite", "icon-picker", "id,favorite,count,atMs"],
    ["icon-invalid", "icon-picker", "code,input,atMs"],
    ["icon-library", "icon-picker", "action,id,count,atMs"],
    ["icon-open", "icon-picker", "open,atMs"],
    ["icon-select", "icon-picker", "id,label,category,glyph,style,coercedFrom,size,variant,gradient,orbitDot,atMs"],
    ["input-bindings-changed", "input-devices", "bindings"],
    ["input-device-enabled", "input-devices", "deviceId,enabled"],
    ["input-layout-switch", "input-devices", "layoutId,activeLayouts"],
    ["input-layouts-changed", "input-devices", "activeLayouts,currentLayout"],
    ["input-settings", "input-devices", "settings"],
    ["layout-apply", "layout-constraints", "rects,violations,container,iterations,atMs"],
    ["layout-conflict", "layout-constraints", "constraints,violations,rects,iterations,atMs"],
    ["layout-overflow", "layout-constraints", "boxes,container,atMs"],
    ["mail-empty-trash", "mail", "messageIds"],
    ["mail-send", "mail", "messageId,from,to,cc,bcc,subject,body,attachments,inReplyTo,attempt"],
    ["maps-location-request", "maps-places", "atMs"],
    ["maps-open-place", "maps-places", "placeId,lat,lon"],
    ["maps-route", "maps-places", "from,to,waypoints,mode,straightLineM"],
    ["maps-search", "maps-places", "query,near,atMs"],
    ["media", "media-player", "action,id,positionMs"],
    ["menu-activate", "menu-context", "menuId,id,label,danger,targetId,path,atMs"],
    ["menu-check", "menu-context", "menuId,id,kind,group,checked,targetId,atMs"],
    ["menu-close", "menu-context", "menuId,kind,targetId,reason,atMs"],
    ["menu-invalid", "menu-context", "code,input,atMs"],
    ["menu-open", "menu-context", "menuId,kind,targetId,depth,placement,submenuId,atMs"],
    ["network-diagnostic", "network-wifi-vpn", "kind,target"],
    ["network-settings", "network-wifi-vpn", "wifiEnabled,airplaneMode,dnsMode,dnsServers,proxyMode,proxyHost,proxyPort"],
    ["vpn-connect", "network-wifi-vpn", "id,name,protocol,endpoint,port,splitTunnel,routes,dns,killSwitch"],
    ["vpn-disconnect", "network-wifi-vpn", "id,name"],
    ["vpn-remove", "network-wifi-vpn", "id,name"],
    ["wifi-connect", "network-wifi-vpn", "ssid,security,savedId,id,needsCredential,hidden"],
    ["wifi-disconnect", "network-wifi-vpn", "interfaceId,ssid"],
    ["wifi-forget", "network-wifi-vpn", "savedId,ssid"],
    ["wifi-scan", "network-wifi-vpn", ""],
    ["task-reminder", "notes-tasks", "id,title,dueMs,priority,snoozed"],
    ["vault-copy", "password-vault", "entryId,field,clearAfterMs"],
    ["vault-entry-create", "password-vault", "entryId,kind,origin"],
    ["vault-entry-delete", "password-vault", "entryId"],
    ["vault-export", "password-vault", "format,metadataOnly,entries,warning"],
    ["vault-generate", "password-vault", "entryId,length,classes,passphraseWords"],
    ["vault-import", "password-vault", "format"],
    ["vault-lock", "password-vault", "vault"],
    ["vault-reveal", "password-vault", "entryId,field,hideAfterMs"],
    ["vault-save", "password-vault", "vault,entries,folders,atMs"],
    ["vault-sync", "password-vault", "vault,entries"],
    ["vault-unlock", "password-vault", "vault,atMs"],
    ["pdf-copy", "pdf-viewer", "documentId,page,text"],
    ["pdf-export-annotations", "pdf-viewer", "documentId,title,annotations"],
    ["pdf-open", "pdf-viewer", "documentId,title,pageCount"],
    ["pdf-print", "pdf-viewer", "documentId,fromPage,toPage,copies"],
    ["pdf-save", "pdf-viewer", "documentId,title,annotations,bookmarks,formValues,missingRequired,atMs"],
    ["pen-button", "pen-tablet", "tabletId,index,pressed,action,atMs"],
    ["pen-configure", "pen-tablet", "tabletId,mode,rotation,curve,leftHanded,enabled,area,display,buttonActions"],
    ["pen-hover", "pen-tablet", "tabletId,x,y,tool,atMs"],
    ["pen-proximity", "pen-tablet", "tabletId,inside,tool,atMs"],
    ["pen-stroke", "pen-tablet", "tabletId,tool,points,pointCount,droppedPoints,bounds,lengthPx,durationMs,avgPressure,maxPressure,atMs"],
    ["pen-stroke-cancelled", "pen-tablet", "tabletId,reason,points,atMs"],
    ["presentation-end", "presentation", "elapsedMs"],
    ["presentation-export", "presentation", "format,title,slides"],
    ["presentation-save", "presentation", "title,slides,atMs"],
    ["presentation-slide", "presentation", "index,transition"],
    ["presentation-start", "presentation", "title,index,total"],
    ["print-job-cancel", "printers-scanners", "jobId"],
    ["print-job-hold", "printers-scanners", "jobId"],
    ["printer-print", "printers-scanners", "jobId,printerId,title,settings,pages,deviceId"],
    ["printer-set-default", "printers-scanners", "printerId"],
    ["printer-test-page", "printers-scanners", "printerId"],
    ["scanner-scan", "printers-scanners", "jobId,scannerId,settings,deviceId"],
    ["remote-clipboard-sync", "remote-desktop", "hostId,direction"],
    ["remote-connect", "remote-desktop", "hostId,address,port,protocol,username,viewOnly,quality,defaultQuality,clipboard,credentialSetup"],
    ["remote-disconnect", "remote-desktop", "hostId"],
    ["remote-file-transfer", "remote-desktop", "hostId,direction,fileName,sizeBytes"],
    ["remote-invite-create", "remote-desktop", "expiresMs,permissions"],
    ["remote-invite-revoke", "remote-desktop", "reason"],
    ["remote-send-keys", "remote-desktop", "hostId,chord"],
    ["remote-session-approve", "remote-desktop", "sessionId,permissions"],
    ["remote-session-deny", "remote-desktop", "sessionId,reason"],
    ["remote-session-end", "remote-desktop", "sessionId,reason"],
    ["remote-sharing-start", "remote-desktop", "viewOnly,requireApproval,permissions"],
    ["remote-sharing-stop", "remote-desktop", ""],
    ["rich-text-change", "rich-text-input", "op,length,caret,selectionStart,selectionEnd,atMs"],
    ["rich-text-copy", "rich-text-input", "text,length,atMs"],
    ["rich-text-format", "rich-text-input", "mark,pending,selectionStart,selectionEnd,atMs"],
    ["rich-text-ime", "rich-text-input", "phase,text,caret,atMs"],
    ["rich-text-selection", "rich-text-input", "anchor,focus,selectionStart,selectionEnd,atMs"],
    ["scene-export", "scene-editor", "format,title,objects,keyframes,includeAnimation,bounds"],
    ["scene-import", "scene-editor", "format,name"],
    ["scene-pause", "scene-editor", "playheadMs"],
    ["scene-play", "scene-editor", "playheadMs,durationMs,loop"],
    ["scene-render", "scene-editor", "title,width,height,camera,background,atMs"],
    ["scene-save", "scene-editor", "title,objects,keyframes,atMs"],
    ["confirm-power", "session-power", "action,expiresAt"],
    ["lock-session", "session-power", "why"],
    ["power", "session-power", "action,why"],
    ["power-confirm-expired", "session-power", "action"],
    ["unlock-session", "session-power", ""],
    ["verify-credential", "session-power", ""],
    ["permission-prompt", "settings-permissions", "prompt"],
    ["permission-result", "settings-permissions", "app,perm,decision,persisted,waiters"],
    ["store-cancel", "software-store", "jobId,appId"],
    ["store-job", "software-store", "jobId,appId,action,fromVersion,toVersion,totalBytes"],
    ["audio-default-device", "sound-audio", "direction,deviceId,reason"],
    ["audio-device-profile", "sound-audio", "deviceId,profile"],
    ["audio-master", "sound-audio", "master,defaultOutput,defaultInput"],
    ["audio-mic-test-start", "sound-audio", "deviceId"],
    ["audio-mic-test-stop", "sound-audio", "deviceId"],
    ["audio-route-stream", "sound-audio", "streamId,app,deviceId"],
    ["audio-settings", "sound-audio", "settings"],
    ["audio-speaker-test", "sound-audio", "deviceId,channel,volume"],
    ["audio-stream-volume", "sound-audio", "streamId,volume,muted"],
    ["sheet-export", "spreadsheet", "format,title,content"],
    ["sheet-save", "spreadsheet", "title,sheets,cells,atMs"],
    ["host-prompt", "storage-disks", "plan,credentialSetup"],
    ["storage-cancel", "storage-disks", "jobId"],
    ["storage-check", "storage-disks", "partitionId,filesystem"],
    ["storage-eject", "storage-disks", "diskId,unmountFirst"],
    ["storage-format", "storage-disks", "partitionId,filesystem,label,encrypt,credentialSetup"],
    ["storage-mount", "storage-disks", "partitionId,mountPoint,readonly"],
    ["storage-partition-delete", "storage-disks", "partitionId"],
    ["storage-partition-resize", "storage-disks", "plan"],
    ["storage-trim", "storage-disks", "partitionId,mountPoint"],
    ["storage-unlock", "storage-disks", "partitionId,credentialSetup"],
    ["storage-unmount", "storage-disks", "partitionId,mountPoint,force"],
    ["process-kill", "system-monitor", "pid,name,nice"],
    ["process-renice", "system-monitor", "pid,name,nice"],
    ["process-resume", "system-monitor", "pid,name,nice"],
    ["process-suspend", "system-monitor", "pid,name,nice"],
    ["process-terminate", "system-monitor", "pid,name,nice"],
    ["service-restart", "system-monitor", "id,name"],
    ["service-start", "system-monitor", "id,name"],
    ["service-stop", "system-monitor", "id,name"],
    ["system-refresh", "system-monitor", "includeProcesses,includeServices"],
    ["accordion-toggle", "tabs-accordion-carousel", "groupId,id,open,openIds,atMs"],
    ["carousel-change", "tabs-accordion-carousel", "groupId,index,id,from,via,atMs"],
    ["disclosure-invalid", "tabs-accordion-carousel", "code,input,atMs"],
    ["tab-close", "tabs-accordion-carousel", "groupId,id,selectedId,remaining,atMs"],
    ["tab-move", "tabs-accordion-carousel", "groupId,id,fromIndex,toIndex,atMs"],
    ["tab-select", "tabs-accordion-carousel", "groupId,id,from,via,atMs"],
    ["terminal-close", "terminal-tabs", "tabId,paneId"],
    ["terminal-spawn", "terminal-tabs", "tabId,paneId,cwd"],
    ["tree-activate", "tree-outline", "id,label,atMs"],
    ["tree-check", "tree-outline", "id,checked,atMs"],
    ["tree-edit", "tree-outline", "id,from,to,atMs"],
    ["tree-expand", "tree-outline", "id,expanded,atMs"],
    ["tree-load-request", "tree-outline", "id,atMs"],
    ["tree-move", "tree-outline", "id,fromParent,toParent,position,targetId,atMs"],
    ["tree-selection", "tree-outline", "selected,cursor,atMs"],
    ["popover-action", "tooltip-popover", "id,actionId,label,danger,atMs"],
    ["popover-close", "tooltip-popover", "id,reason,depth,atMs"],
    ["popover-open", "tooltip-popover", "id,title,via,depth,placement,atMs"],
    ["tooltip-hide", "tooltip-popover", "id,reason,atMs"],
    ["tooltip-invalid", "tooltip-popover", "code,input,atMs"],
    ["tooltip-show", "tooltip-popover", "id,text,via,placement,atMs"],
    ["calendar-select", "tray-clock", "year,month,day"],
    ["set-volume", "tray-clock", "percent,muted"],
    ["update-cancel", "updates-firmware", "updateId"],
    ["update-check", "updates-firmware", "channel"],
    ["update-download", "updates-firmware", "updateId,componentId,version,sizeBytes,channel,resume"],
    ["update-install", "updates-firmware", "updateId,componentId,version,requiresReboot"],
    ["update-pause", "updates-firmware", "updateId"],
    ["update-reboot", "updates-firmware", ""],
    ["update-rollback", "updates-firmware", "componentId,toVersion,fromVersion"],
    ["update-settings", "updates-firmware", "settings"],
    ["session-lock", "users-accounts", "sessionId,userId"],
    ["session-logout", "users-accounts", "sessionId,userId"],
    ["user-create", "users-accounts", "operationId,username,displayName,accountKind,groups,credentialSetup"],
    ["user-delete", "users-accounts", "operationId,userId,username,removeHome"],
    ["user-password-change", "users-accounts", "userId,username,credentialSetup,minLength"],
    ["user-patch", "users-accounts", "userId,patch"],
    ["user-policy", "users-accounts", "policy"],
    ["user-switch", "users-accounts", "userId,username,existingSession"],
    ["video-export", "video-editor", "format,title,fps,width,height,fromMs,toMs,durationMs,tracks,clips,chapters,cues"],
    ["video-pause", "video-editor", "playheadMs"],
    ["video-play", "video-editor", "playheadMs,inMs,outMs,loop"],
    ["video-save", "video-editor", "title,tracks,clips,durationMs,atMs"],
    ["container-clone", "virtualization", "guestId,kind"],
    ["container-create", "virtualization", "guestId,kind"],
    ["container-delete", "virtualization", "guestId,kind"],
    ["container-pause", "virtualization", "guestId,kind"],
    ["container-reset", "virtualization", "guestId,kind"],
    ["container-resume", "virtualization", "guestId,kind"],
    ["container-snapshot-create", "virtualization", "guestId,kind"],
    ["container-snapshot-delete", "virtualization", "guestId,kind"],
    ["container-snapshot-restore", "virtualization", "guestId,kind"],
    ["container-start", "virtualization", "guestId,kind"],
    ["container-stop", "virtualization", "guestId,kind"],
    ["container-suspend", "virtualization", "guestId,kind"],
    ["vm-clone", "virtualization", "guestId,kind"],
    ["vm-create", "virtualization", "guestId,kind"],
    ["vm-delete", "virtualization", "guestId,kind"],
    ["vm-pause", "virtualization", "guestId,kind"],
    ["vm-reset", "virtualization", "guestId,kind"],
    ["vm-resume", "virtualization", "guestId,kind"],
    ["vm-snapshot-create", "virtualization", "guestId,kind"],
    ["vm-snapshot-delete", "virtualization", "guestId,kind"],
    ["vm-snapshot-restore", "virtualization", "guestId,kind"],
    ["vm-start", "virtualization", "guestId,kind"],
    ["vm-stop", "virtualization", "guestId,kind"],
    ["vm-suspend", "virtualization", "guestId,kind"],
    ["voice-command", "voice-control", "commandId,action,argument,atMs"],
    ["voice-confirm-request", "voice-control", "commandId,prompt,timeoutMs,atMs"],
    ["voice-listen-start", "voice-control", "language,wakePhrase,timeoutMs,atMs"],
    ["voice-listen-stop", "voice-control", "reason,atMs"],
    ["voice-no-match", "voice-control", "reason,text,confidence,atMs"],
    ["voice-speak", "voice-control", "text,language,atMs"],
    ["voice-delete", "voice-recorder", "id,uri"],
    ["voice-export", "voice-recorder", "id,uri,format,includeTranscript"],
    ["voice-play", "voice-recorder", "id,uri,positionMs,speed"],
    ["voice-play-ended", "voice-recorder", "id"],
    ["voice-play-pause", "voice-recorder", "id,positionMs"],
    ["voice-play-stop", "voice-recorder", "id"],
    ["voice-record-discard", "voice-recorder", "id"],
    ["voice-record-pause", "voice-recorder", "id"],
    ["voice-record-resume", "voice-recorder", "id"],
    ["voice-record-start", "voice-recorder", "id,format,sampleRate,bitrateKbps,maxDurationMs,atMs"],
    ["voice-record-stop", "voice-recorder", "id,durationMs,atMs"],
    ["voice-seek", "voice-recorder", "id,positionMs"],
    ["voice-transcribe", "voice-recorder", "id,uri,language,attempt,atMs"],
    ["voice-transcribe-cancel", "voice-recorder", "id"],
    ["voice-trim", "voice-recorder", "id,uri,startMs,endMs,durationMs"],
    ["alarm", "weather-clock", "id,label,snoozed,lateMs"],
    ["timer-done", "weather-clock", "label,lateMs"],
    ["weather-refresh", "weather-clock", "locationIds,atMs"],
    ["numeric-invalid", "slider-range-stepper", "code,input,atMs"],
    ["range-change", "slider-range-stepper", "id,low,high,fromLow,fromHigh,thumb,via,lowText,highText,atMs"],
    ["slider-change", "slider-range-stepper", "id,value,from,phase,via,percent,valueText,atMs"],
    ["slider-drag", "slider-range-stepper", "id,phase,value,from,atMs"],
    ["stepper-change", "slider-range-stepper", "id,value,from,via,valueText,atMs"],
    ["loading-invalid", "progress-spinner-skeleton", "code,input,atMs"],
    ["progress-change", "progress-spinner-skeleton", "id,value,max,percent,indeterminate,state,message,etaMs,atMs"],
    ["progress-complete", "progress-spinner-skeleton", "id,value,percent,message,atMs"],
    ["progress-error", "progress-spinner-skeleton", "id,value,percent,message,atMs"],
    ["skeleton-state", "progress-spinner-skeleton", "id,state,blocks,atMs"],
    ["spinner-state", "progress-spinner-skeleton", "id,active,visible,label,atMs"],
    ["avatar-image", "badge-avatar-presence", "id,image,from,fallback,atMs"],
    ["badge-change", "badge-avatar-presence", "id,action,count,from,display,visible,tone,atMs"],
    ["badge-clear", "badge-avatar-presence", "id,from,atMs"],
    ["identity-invalid", "badge-avatar-presence", "code,input,atMs"],
    ["presence-change", "badge-avatar-presence", "id,status,from,message,via,atMs"],
    ["breadcrumb-change", "pagination-breadcrumb-stepper-nav", "id,action,currentId,depth,atMs"],
    ["breadcrumb-navigate", "pagination-breadcrumb-stepper-nav", "id,crumbId,href,from,depth,atMs"],
    ["navigation-invalid", "pagination-breadcrumb-stepper-nav", "code,input,atMs"],
    ["pagination-change", "pagination-breadcrumb-stepper-nav", "id,page,from,pageCount,pageSize,totalItems,rangeStart,rangeEnd,via,atMs"],
    ["stepper-nav-blocked", "pagination-breadcrumb-stepper-nav", "id,reason,activeId,targetId,atMs"],
    ["stepper-nav-change", "pagination-breadcrumb-stepper-nav", "id,activeId,from,activeIndex,totalSteps,finished,via,atMs"],
    ["toast-action", "toast-snackbar-queue", "id,actionId,label,count,atMs"],
    ["toast-dismiss", "toast-snackbar-queue", "id,reason,count,atMs"],
    ["toast-expire", "toast-snackbar-queue", "id,kind,count,atMs"],
    ["toast-invalid", "toast-snackbar-queue", "code,input,atMs"],
    ["toast-queued", "toast-snackbar-queue", "id,kind,priority,queueLength,atMs"],
    ["toast-show", "toast-snackbar-queue", "id,kind,message,title,priority,count,durationMs,actionId,position,mode,atMs"],
    ["rating-change", "rating-review", "id,value,from,max,via,atMs"],
    ["rating-hover", "rating-review", "id,hover,value,max,atMs"],
    ["rating-review-invalid", "rating-review", "code,input,atMs"],
    ["review-flag", "rating-review", "id,targetId,flagged,reason,atMs"],
    ["review-helpful", "rating-review", "id,targetId,helpful,atMs"],
    ["review-submit", "rating-review", "id,targetId,author,rating,title,verified,atMs"],
    ["tag-add", "tag-chip-token-input", "id,value,tags,via,atMs"],
    ["tag-clear", "tag-chip-token-input", "id,cleared,tags,atMs"],
    ["tag-edit", "tag-chip-token-input", "id,value,from,index,tags,atMs"],
    ["tag-invalid", "tag-chip-token-input", "code,input,atMs"],
    ["tag-move", "tag-chip-token-input", "id,value,fromIndex,toIndex,tags,atMs"],
    ["tag-remove", "tag-chip-token-input", "id,value,index,tags,via,atMs"],
    ["search-clear", "search-filter-sort-bar", "id,scope,query,filterCount,atMs"],
    ["search-filter", "search-filter-sort-bar", "id,fieldId,value,filterCount,query,atMs"],
    ["search-invalid", "search-filter-sort-bar", "code,input,atMs"],
    ["search-query", "search-filter-sort-bar", "id,query,from,filterCount,sortId,direction,via,atMs"],
    ["search-sort", "search-filter-sort-bar", "id,sortId,from,direction,fromDirection,atMs"],
    ["search-view", "search-filter-sort-bar", "id,name,action,query,filterCount,sortId,direction,atMs"],
    ["kanban-card-add", "kanban-board", "boardId,cardId,columnId,blocked,reason,count,wipLimit,atMs"],
    ["kanban-card-move", "kanban-board", "boardId,cardId,fromColumnId,toColumnId,index,blocked,reason,via,atMs"],
    ["kanban-card-remove", "kanban-board", "boardId,cardId,columnId,action,atMs"],
    ["kanban-card-update", "kanban-board", "boardId,cardId,columnId,title,priority,atMs"],
    ["kanban-column", "kanban-board", "boardId,columnId,action,label,wipLimit,collapsed,count,atMs"],
    ["kanban-invalid", "kanban-board", "code,input,atMs"],
    ["timeline-entry", "timeline-activity-feed", "feedId,entryId,action,kind,actorId,evictedId,unread,atMs"],
    ["timeline-filter", "timeline-activity-feed", "feedId,kind,actorId,query,unreadOnly,total,atMs"],
    ["timeline-invalid", "timeline-activity-feed", "code,input,atMs"],
    ["timeline-pin", "timeline-activity-feed", "feedId,entryId,pinned,atMs"],
    ["timeline-react", "timeline-activity-feed", "feedId,entryId,kind,actorId,reacted,count,atMs"],
    ["timeline-read", "timeline-activity-feed", "feedId,entryId,all,changed,unread,atMs"],
    ["map-cluster", "map-pins-clustering", "mapId,clusterId,count,pinIds,center,zoom,atMs"],
    ["map-invalid", "map-pins-clustering", "code,input,atMs"],
    ["map-pin-add", "map-pins-clustering", "mapId,pinId,action,lat,lng,category,total,atMs"],
    ["map-pin-remove", "map-pins-clustering", "mapId,pinId,total,atMs"],
    ["map-pin-select", "map-pins-clustering", "mapId,pinId,from,label,lat,lng,via,atMs"],
    ["map-viewport", "map-pins-clustering", "mapId,center,zoom,bounds,via,visible,atMs"],
    ["schedule-conflict", "calendar-scheduler-drag", "schedulerId,eventId,action,resourceId,startMs,endMs,conflicts,atMs"],
    ["schedule-event-add", "calendar-scheduler-drag", "schedulerId,eventId,action,resourceId,startMs,endMs,allDay,conflicts,atMs"],
    ["schedule-event-move", "calendar-scheduler-drag", "schedulerId,eventId,resourceId,fromResourceId,startMs,endMs,fromStartMs,fromEndMs,conflicts,via,atMs"],
    ["schedule-event-remove", "calendar-scheduler-drag", "schedulerId,eventId,resourceId,startMs,endMs,atMs"],
    ["schedule-event-resize", "calendar-scheduler-drag", "schedulerId,eventId,resourceId,edge,startMs,endMs,fromStartMs,fromEndMs,conflicts,via,atMs"],
    ["schedule-invalid", "calendar-scheduler-drag", "code,input,atMs"],
    ["gantt-dependency", "gantt-project-timeline", "projectId,fromId,toId,action,lagDays,atMs"],
    ["gantt-invalid", "gantt-project-timeline", "code,input,atMs"],
    ["gantt-progress", "gantt-project-timeline", "projectId,taskId,progress,from,projectProgress,atMs"],
    ["gantt-task-add", "gantt-project-timeline", "projectId,taskId,action,startDay,endDay,durationDays,progress,atMs"],
    ["gantt-task-move", "gantt-project-timeline", "projectId,taskId,startDay,endDay,fromStartDay,fromEndDay,shifted,via,atMs"],
    ["gantt-task-remove", "gantt-project-timeline", "projectId,taskId,removedDeps,atMs"],
    ["mindmap-invalid", "mind-map-graph", "code,input,atMs"],
    ["mindmap-link", "mind-map-graph", "mapId,linkId,action,fromId,toId,atMs"],
    ["mindmap-node-add", "mind-map-graph", "mapId,nodeId,action,parentId,depth,atMs"],
    ["mindmap-node-move", "mind-map-graph", "mapId,nodeId,parentId,fromParentId,order,side,atMs"],
    ["mindmap-node-remove", "mind-map-graph", "mapId,nodeId,parentId,removed,removedLinks,atMs"],
    ["mindmap-view", "mind-map-graph", "mapId,nodeId,action,selectedId,visible,from,atMs"],
    ["flow-edge", "flowchart-diagram", "diagramId,edgeId,action,fromId,toId,label,atMs"],
    ["flow-invalid", "flowchart-diagram", "code,input,atMs"],
    ["flow-node-add", "flowchart-diagram", "diagramId,nodeId,action,kind,x,y,atMs"],
    ["flow-node-move", "flowchart-diagram", "diagramId,nodeId,x,y,fromX,fromY,via,atMs"],
    ["flow-node-remove", "flowchart-diagram", "diagramId,nodeId,kind,removedEdges,atMs"],
    ["flow-validation", "flowchart-diagram", "diagramId,ok,errorCount,warningCount,errors,atMs"],
    ["whiteboard-cursor", "whiteboard-collaboration", "boardId,participantId,x,y,tool,seq,atMs"],
    ["whiteboard-invalid", "whiteboard-collaboration", "code,input,atMs"],
    ["whiteboard-object", "whiteboard-collaboration", "boardId,objectId,action,kind,participantId,atMs"],
    ["whiteboard-presence", "whiteboard-collaboration", "boardId,participantId,action,status,color,atMs"],
    ["whiteboard-stroke", "whiteboard-collaboration", "boardId,strokeId,action,points,bounds,participantId,atMs"],
    ["whiteboard-viewport", "whiteboard-collaboration", "boardId,x,y,zoom,followId,atMs"],
    ["pivot-chart", "spreadsheet-chart-pivot", "pivotId,chartKind,categories,series,stacked,atMs"],
    ["pivot-configure", "spreadsheet-chart-pivot", "pivotId,action,rowFields,colFields,valueField,agg,filters,atMs"],
    ["pivot-drill", "spreadsheet-chart-pivot", "pivotId,rowKey,colKey,count,atMs"],
    ["pivot-export", "spreadsheet-chart-pivot", "pivotId,format,lines,atMs"],
    ["pivot-invalid", "spreadsheet-chart-pivot", "code,input,atMs"],
    ["pivot-result", "spreadsheet-chart-pivot", "pivotId,matched,rowCount,colCount,grandTotal,agg,atMs"],
    ["mux-invalid", "terminal-multiplexer-panes", "code,input,atMs"],
    ["mux-layout", "terminal-multiplexer-panes", "sessionId,windowId,layout,panes,atMs"],
    ["mux-pane", "terminal-multiplexer-panes", "sessionId,windowId,paneId,action,dir,cwd,command,atMs"],
    ["mux-send", "terminal-multiplexer-panes", "sessionId,windowId,paneId,text,keys,broadcast,atMs"],
    ["mux-session", "terminal-multiplexer-panes", "sessionId,action,attached,windows,atMs"],
    ["mux-window", "terminal-multiplexer-panes", "sessionId,windowId,action,activeWindowId,panes,atMs"],
    ["debug-breakpoint", "debugger-ui", "sessionId,breakpointId,action,kind,path,line,target,enabled,condition,logMessage,atMs"],
    ["debug-control", "debugger-ui", "sessionId,action,threadId,path,line,atMs"],
    ["debug-evaluate", "debugger-ui", "sessionId,requestId,expression,watchId,frameId,atMs"],
    ["debug-inspect", "debugger-ui", "sessionId,action,threadId,frameId,requestId,watchId,expression,atMs"],
    ["debug-invalid", "debugger-ui", "code,input,atMs"],
    ["debug-session", "debugger-ui", "sessionId,action,state,program,stopOnEntry,envNames,atMs"],
    ["flame-compare", "profiler-flame-graph", "baselineId,currentId,movers,thresholdPp,atMs"],
    ["flame-view", "profiler-flame-graph", "profileId,action,zoomPath,search,matchedPercent,atMs"],
    ["profile-export", "profiler-flame-graph", "profileId,format,lines,total,atMs"],
    ["profile-invalid", "profiler-flame-graph", "code,input,atMs"],
    ["profile-result", "profiler-flame-graph", "profileId,total,stacks,frames,topSelf,atMs"],
    ["profile-session", "profiler-flame-graph", "profileId,action,state,target,atMs"],
    ["git-branch", "git-ui", "repoId,action,name,from,checkout,confirm,atMs"],
    ["git-commit", "git-ui", "repoId,message,subject,amend,signoff,staged,atMs"],
    ["git-invalid", "git-ui", "code,input,atMs"],
    ["git-stage", "git-ui", "repoId,action,paths,confirm,atMs"],
    ["git-stash", "git-ui", "repoId,action,index,message,includeUntracked,confirm,atMs"],
    ["git-sync", "git-ui", "repoId,action,remote,branch,forceWithLease,setUpstream,ahead,behind,atMs"],
    ["pkg-invalid", "package-manager-ui", "code,input,atMs"],
    ["pkg-pin", "package-manager-ui", "name,action,state,atMs"],
    ["pkg-plan", "package-manager-ui", "ok,steps,problems,downloadBytes,diskDeltaBytes,atMs"],
    ["pkg-select", "package-manager-ui", "action,name,selected,atMs"],
    ["pkg-source", "package-manager-ui", "sourceId,action,url,enabled,atMs"],
    ["pkg-transaction", "package-manager-ui", "action,state,steps,atMs"],
    ["log-bookmark", "log-viewer", "entryId,action,bookmarked,atMs"],
    ["log-export", "log-viewer", "format,lines,truncated,atMs"],
    ["log-filter", "log-viewer", "minLevel,sourceId,query,regex,visible,atMs"],
    ["log-follow", "log-viewer", "action,follow,total,atMs"],
    ["log-ingest", "log-viewer", "sourceId,added,total,evicted,errors,atMs"],
    ["log-invalid", "log-viewer", "code,input,atMs"],
    ["api-collection", "api-client", "collectionId,action,requests,atMs"],
    ["api-environment", "api-client", "environmentId,action,vars,active,atMs"],
    ["api-export", "api-client", "collectionId,requestId,format,atMs"],
    ["api-invalid", "api-client", "code,input,atMs"],
    ["api-request", "api-client", "seq,collectionId,requestId,method,url,headers,bodyKind,body,authKind,authRef,timeoutMs,atMs"],
    ["api-response", "api-client", "seq,collectionId,requestId,status,durationMs,assertionsPassed,assertions,atMs"],
    ["md-document", "markdown-editor", "documentId,action,mode,dirty,blocks,atMs"],
    ["md-edit", "markdown-editor", "documentId,action,dirty,length,blocks,atMs"],
    ["md-export", "markdown-editor", "documentId,format,length,atMs"],
    ["md-invalid", "markdown-editor", "code,input,atMs"],
    ["md-navigate", "markdown-editor", "documentId,slug,line,atMs"],
    ["md-preview", "markdown-editor", "documentId,mode,blocks,diagnostics,syncBlock,atMs"],
    ["regex-case", "regex-tester", "caseId,action,cases,atMs"],
    ["regex-export", "regex-tester", "target,pattern,flags,length,atMs"],
    ["regex-invalid", "regex-tester", "code,input,atMs"],
    ["regex-library", "regex-tester", "entryId,action,entries,atMs"],
    ["regex-pattern", "regex-tester", "pattern,flags,groups,atMs"],
    ["regex-replace", "regex-tester", "pattern,flags,count,length,atMs"],
    ["regex-test", "regex-tester", "pattern,flags,matches,truncated,casesPassed,cases,atMs"],
    ["data-document", "json-xml-editor", "documentId,action,format,nodes,dirty,atMs"],
    ["data-edit", "json-xml-editor", "documentId,action,path,nodes,dirty,atMs"],
    ["data-format", "json-xml-editor", "documentId,action,length,applied,losses,atMs"],
    ["data-invalid", "json-xml-editor", "code,input,atMs"],
    ["data-query", "json-xml-editor", "documentId,query,results,atMs"],
    ["data-validate", "json-xml-editor", "documentId,valid,errors,atMs"],
    ["diff-apply", "diff-merge-editor", "hunks,applied,length,atMs"],
    ["diff-compare", "diff-merge-editor", "left,right,hunks,adds,dels,atMs"],
    ["diff-export", "diff-merge-editor", "format,hunks,length,atMs"],
    ["diff-hunk", "diff-merge-editor", "index,total,aStart,bStart,atMs"],
    ["diff-invalid", "diff-merge-editor", "code,input,atMs"],
    ["diff-merge", "diff-merge-editor", "conflicts,unresolved,clean,atMs"],
    ["diff-resolve", "diff-merge-editor", "conflictId,choice,unresolved,atMs"],
    ["hex-open", "hex-editor", "documentId,length,allowResize,atMs"],
    ["hex-edit", "hex-editor", "documentId,action,offset,length,dirty,atMs"],
    ["hex-search", "hex-editor", "documentId,patternLength,hits,truncated,atMs"],
    ["hex-inspect", "hex-editor", "documentId,offset,strings,atMs"],
    ["hex-export", "hex-editor", "documentId,format,length,bytes,atMs"],
    ["hex-invalid", "hex-editor", "code,input,atMs"],
    ["archive-open", "archive-manager", "archiveId,format,entries,unsafe,encrypted,atMs"],
    ["archive-plan", "archive-manager", "archiveId,destination,entries,refused,totalBytes,overwrite,atMs"],
    ["archive-extract", "archive-manager", "archiveId,action,state,doneBytes,totalBytes,atMs"],
    ["archive-create", "archive-manager", "name,format,entries,skipped,totalBytes,estimatedBytes,volumes,atMs"],
    ["archive-verify", "archive-manager", "archiveId,valid,problems,warnings,atMs"],
    ["archive-invalid", "archive-manager", "code,input,atMs"],
    ["disk-open", "disk-image", "imageId,format,sizeBytes,partitions,problems,atMs"],
    ["disk-partition", "disk-image", "imageId,action,destructive,steps,atMs"],
    ["disk-mount", "disk-image", "imageId,action,mountPoint,readOnly,atMs"],
    ["disk-burn", "disk-image", "imageId,action,targetId,sizeBytes,state,atMs"],
    ["disk-verify", "disk-image", "imageId,valid,problems,warnings,atMs"],
    ["disk-invalid", "disk-image", "code,input,atMs"],
    ["asset-library", "font-icon-asset-manager", "action,assetId,fonts,icons,atMs"],
    ["asset-inspect", "font-icon-asset-manager", "assetId,kind,size,missing,atMs"],
    ["asset-install", "font-icon-asset-manager", "scope,assets,totalBytes,warnings,atMs"],
    ["asset-export", "font-icon-asset-manager", "format,fonts,icons,excluded,length,atMs"],
    ["asset-audit", "font-icon-asset-manager", "findings,fonts,icons,atMs"],
    ["asset-invalid", "font-icon-asset-manager", "code,input,atMs"],
    ["calc-evaluate", "calculator-converter", "entryId,value,display,angleMode,atMs"],
    ["calc-convert", "calculator-converter", "entryId,from,to,category,value,display,atMs"],
    ["calc-history", "calculator-converter", "action,entryId,entries,atMs"],
    ["calc-memory", "calculator-converter", "action,name,registers,atMs"],
    ["calc-export", "calculator-converter", "format,entries,length,atMs"],
    ["calc-invalid", "calculator-converter", "code,input,atMs"],
    ["translate-request", "translator-dictionary", "requestId,sourceLang,targetLang,chars,segments,script,sensitive,atMs"],
    ["translate-result", "translator-dictionary", "requestId,state,targetLang,warnings,atMs"],
    ["dictionary-lookup", "translator-dictionary", "action,lang,query,results,atMs"],
    ["translate-history", "translator-dictionary", "action,entries,favorites,atMs"],
    ["translate-glossary", "translator-dictionary", "action,entries,length,atMs"],
    ["translate-invalid", "translator-dictionary", "code,input,atMs"],
    ["code-encode", "qr-barcode", "symbology,kind,chars,version,atMs"],
    ["code-decode", "qr-barcode", "symbology,kind,chars,warnings,atMs"],
    ["code-validate", "qr-barcode", "symbology,valid,problems,atMs"],
    ["code-history", "qr-barcode", "action,entries,atMs"],
    ["code-export", "qr-barcode", "format,entries,length,atMs"],
    ["code-invalid", "qr-barcode", "code,input,atMs"],
    ["ocr-enqueue", "clipboard-ocr-queue", "jobId,source,state,duplicate,atMs"],
    ["ocr-dispatch", "clipboard-ocr-queue", "jobId,source,lang,attempt,atMs"],
    ["ocr-complete", "clipboard-ocr-queue", "jobId,state,words,warnings,atMs"],
    ["ocr-queue", "clipboard-ocr-queue", "action,affected,queued,running,atMs"],
    ["ocr-export", "clipboard-ocr-queue", "jobId,format,length,redacted,atMs"],
    ["ocr-invalid", "clipboard-ocr-queue", "code,input,atMs"],
    ["feed-subscribe", "rss-feed-reader", "feedId,folder,isPrivate,feeds,atMs"],
    ["feed-refresh", "rss-feed-reader", "due,feeds,forced,atMs"],
    ["feed-ingest", "rss-feed-reader", "feedId,added,updated,pruned,state,atMs"],
    ["feed-read", "rss-feed-reader", "action,affected,shown,total,atMs"],
    ["feed-organize", "rss-feed-reader", "action,affected,feeds,atMs"],
    ["feed-export", "rss-feed-reader", "format,feeds,excluded,length,atMs"],
    ["feed-invalid", "rss-feed-reader", "code,input,atMs"],
    ["podcast-library", "podcast-audiobook", "action,showId,added,updated,shows,atMs"],
    ["podcast-playback", "podcast-audiobook", "action,episodeId,state,positionMs,rate,atMs"],
    ["podcast-queue", "podcast-audiobook", "action,queued,episodeId,atMs"],
    ["podcast-download", "podcast-audiobook", "action,planned,skipped,bytes,atMs"],
    ["podcast-export", "podcast-audiobook", "format,shows,excluded,length,atMs"],
    ["podcast-invalid", "podcast-audiobook", "code,input,atMs"],
    ["meeting-schedule", "video-call-meeting", "action,meetingId,meetings,atMs"],
    ["meeting-session", "video-call-meeting", "action,meetingId,state,participants,atMs"],
    ["meeting-roster", "video-call-meeting", "action,affected,participants,waiting,atMs"],
    ["meeting-media", "video-call-meeting", "action,participantId,muted,videoOn,sharing,recording,atMs"],
    ["meeting-chat", "video-call-meeting", "action,messages,chars,atMs"],
    ["meeting-invalid", "video-call-meeting", "code,input,atMs"],
    ["capture-source", "screen-recording-stream", "action,sources,refused,atMs"],
    ["capture-scene", "screen-recording-stream", "action,sceneId,layers,scenes,atMs"],
    ["capture-record", "screen-recording-stream", "action,sceneId,state,elapsedMs,atMs"],
    ["capture-stream", "screen-recording-stream", "action,sceneId,state,viewers,grade,atMs"],
    ["capture-export", "screen-recording-stream", "format,markers,length,atMs"],
    ["capture-invalid", "screen-recording-stream", "code,input,atMs"],
    ["shop-catalog", "shopping-cart", "action,products,shown,atMs"],
    ["shop-cart", "shopping-cart", "action,items,totalCents,wishlist,atMs"],
    ["shop-checkout", "shopping-cart", "action,orderId,totalCents,items,atMs"],
    ["shop-order", "shopping-cart", "action,orderId,state,orders,atMs"],
    ["shop-export", "shopping-cart", "format,items,length,atMs"],
    ["shop-invalid", "shopping-cart", "code,input,atMs"],
    ["travel-trip", "travel-itinerary", "action,tripId,trips,segments,atMs"],
    ["travel-segment", "travel-itinerary", "action,tripId,segmentId,segments,warnings,atMs"],
    ["travel-booking", "travel-itinerary", "action,tripId,segmentId,status,alerts,atMs"],
    ["travel-checklist", "travel-itinerary", "action,tripId,done,total,atMs"],
    ["travel-export", "travel-itinerary", "format,tripId,segments,length,atMs"],
    ["travel-invalid", "travel-itinerary", "code,input,atMs"],
    ["home-device", "home-automation", "action,deviceId,devices,rooms,atMs"],
    ["home-command", "home-automation", "action,steps,skipped,sensitive,atMs"],
    ["home-scene", "home-automation", "action,sceneId,scenes,steps,atMs"],
    ["home-rule", "home-automation", "action,ruleId,rules,fired,atMs"],
    ["home-export", "home-automation", "format,devices,length,atMs"],
    ["home-invalid", "home-automation", "code,input,atMs"],
    ["habit-define", "habit-streak", "action,habitId,habits,atMs"],
    ["habit-checkin", "habit-streak", "action,habitId,date,state,checkins,atMs"],
    ["habit-streak", "habit-streak", "action,habitId,habits,atRisk,atMs"],
    ["habit-reminder", "habit-streak", "action,habitId,reminders,planned,atMs"],
    ["habit-export", "habit-streak", "format,habits,checkins,length,atMs"],
    ["habit-invalid", "habit-streak", "code,input,atMs"],
    ["study-deck", "study-flashcards", "action,deckId,decks,cards,atMs"],
    ["study-card", "study-flashcards", "action,deckId,cardId,cards,shown,atMs"],
    ["study-review", "study-flashcards", "action,deckId,cardId,remaining,graded,atMs"],
    ["study-session", "study-flashcards", "action,state,phase,cycle,atMs"],
    ["study-export", "study-flashcards", "format,deckId,cards,length,atMs"],
    ["study-invalid", "study-flashcards", "code,input,atMs"],
    ["language-course", "language-learning", "action,courseId,courses,lessons,atMs"],
    ["language-lesson", "language-learning", "action,courseId,lessonId,lessons,exercises,atMs"],
    ["language-practice", "language-learning", "action,courseId,remaining,correct,xp,atMs"],
    ["language-progress", "language-learning", "action,courseId,completedLessons,totalXp,streakDays,atMs"],
    ["language-export", "language-learning", "format,courseId,courses,length,atMs"],
    ["language-invalid", "language-learning", "code,input,atMs"],
    ["music-piece", "music-practice", "action,pieceId,pieces,sections,atMs"],
    ["music-metronome", "music-practice", "action,state,bpm,events,atMs"],
    ["music-tuner", "music-practice", "action,targetNote,cents,inTune,atMs"],
    ["music-session", "music-practice", "action,pieceId,state,attempts,bestBpm,atMs"],
    ["music-export", "music-practice", "format,pieces,attempts,length,atMs"],
    ["music-invalid", "music-practice", "code,input,atMs"],
    ["drawanim-project", "drawing-animation", "action,projectId,projects,frames,atMs"],
    ["drawanim-frame", "drawing-animation", "action,projectId,frames,currentIndex,strokes,atMs"],
    ["drawanim-layer", "drawing-animation", "action,projectId,layers,layerId,atMs"],
    ["drawanim-playback", "drawing-animation", "action,projectId,state,frameIndex,loops,atMs"],
    ["drawanim-export", "drawing-animation", "format,projectId,frames,length,atMs"],
    ["drawanim-invalid", "drawing-animation", "code,input,atMs"],
    ["rpg-quest", "game-quest-inventory", "action,questId,state,quests,atMs"],
    ["rpg-inventory", "game-quest-inventory", "action,itemId,count,slotsUsed,atMs"],
    ["rpg-character", "game-quest-inventory", "action,level,xp,currency,atMs"],
    ["rpg-shop", "game-quest-inventory", "action,itemId,count,currency,atMs"],
    ["rpg-export", "game-quest-inventory", "format,quests,stacks,length,atMs"],
    ["rpg-invalid", "game-quest-inventory", "code,input,atMs"],
    ["particle-scene", "simulation-particle", "action,width,height,attractors,atMs"],
    ["particle-emitter", "simulation-particle", "action,emitterId,emitters,particles,atMs"],
    ["particle-sim", "simulation-particle", "action,state,particles,steps,atMs"],
    ["particle-preset", "simulation-particle", "action,preset,emitters,particles,atMs"],
    ["particle-export", "simulation-particle", "format,particles,steps,length,atMs"],
    ["particle-invalid", "simulation-particle", "code,input,atMs"],
    ["circuit-component", "circuit-electronics", "action,componentId,components,nodes,atMs"],
    ["circuit-wire", "circuit-electronics", "action,wireId,wires,nodes,atMs"],
    ["circuit-solve", "circuit-electronics", "action,ok,components,warnings,totalPowerWatts,atMs"],
    ["circuit-probe", "circuit-electronics", "action,probeId,probes,atMs"],
    ["circuit-export", "circuit-electronics", "format,components,warnings,length,atMs"],
    ["circuit-invalid", "circuit-electronics", "code,input,atMs"],
    ["astro-body", "astronomy-planetarium", "action,bodyId,bodies,watched,atMs"],
    ["astro-observer", "astronomy-planetarium", "action,latitudeDeg,longitudeDeg,atMs"],
    ["astro-sky", "astronomy-planetarium", "action,epochMs,skyState,aboveHorizon,atMs"],
    ["astro-tour", "astronomy-planetarium", "action,tourId,state,index,tours,atMs"],
    ["astro-export", "astronomy-planetarium", "format,bodies,aboveHorizon,length,atMs"],
    ["astro-invalid", "astronomy-planetarium", "code,input,atMs"],
    ["chem-element", "chemistry-periodic", "action,symbol,shown,favorites,atMs"],
    ["chem-compound", "chemistry-periodic", "action,formula,molarMass,saved,atMs"],
    ["chem-reaction", "chemistry-periodic", "action,equation,species,limitingReagent,atMs"],
    ["chem-lab", "chemistry-periodic", "action,entryId,entries,hazardEntries,atMs"],
    ["chem-export", "chemistry-periodic", "format,elements,saved,length,atMs"],
    ["chem-invalid", "chemistry-periodic", "code,input,atMs"],
    ["geo-place", "geography-quiz-atlas", "action,placeId,shown,atMs"],
    ["geo-atlas", "geography-quiz-atlas", "action,placeId,visited,routeStops,atMs"],
    ["geo-quiz", "geography-quiz-atlas", "action,state,mode,answered,correct,atMs"],
    ["geo-progress", "geography-quiz-atlas", "action,attempts,correct,placesSeen,atMs"],
    ["geo-export", "geography-quiz-atlas", "format,places,routeStops,length,atMs"],
    ["geo-invalid", "geography-quiz-atlas", "code,input,atMs"],
    ["phys-body", "physics-mechanics", "action,bodyId,bodies,springs,atMs"],
    ["phys-world", "physics-mechanics", "action,preset,bodies,gravityY,atMs"],
    ["phys-sim", "physics-mechanics", "action,state,steps,bodies,atMs"],
    ["phys-measure", "physics-mechanics", "action,measures,totalJ,steps,atMs"],
    ["phys-export", "physics-mechanics", "format,bodies,steps,length,atMs"],
    ["phys-invalid", "physics-mechanics", "code,input,atMs"],
    ["math-function", "math-graph-explorer", "action,functionId,functions,atMs"],
    ["math-graph", "math-graph-explorer", "action,series,points,xMin,xMax,atMs"],
    ["math-analysis", "math-graph-explorer", "action,functionId,value,found,atMs"],
    ["math-param", "math-graph-explorer", "action,a,b,c,d,atMs"],
    ["math-export", "math-graph-explorer", "format,functions,length,atMs"],
    ["math-invalid", "math-graph-explorer", "code,input,atMs"],
    ["hist-event", "history-timeline-atlas", "action,eventId,shown,atMs"],
    ["hist-atlas", "history-timeline-atlas", "action,eventId,bookmarked,atMs"],
    ["hist-timeline", "history-timeline-atlas", "action,events,lanes,atMs"],
    ["hist-tour", "history-timeline-atlas", "action,state,index,total,atMs"],
    ["hist-export", "history-timeline-atlas", "format,events,length,atMs"],
    ["hist-invalid", "history-timeline-atlas", "code,input,atMs"],
    ["art-color", "art-color-studio", "action,hex,ratio,atMs"],
    ["art-harmony", "art-color-studio", "action,kind,colors,baseHex,atMs"],
    ["art-palette", "art-color-studio", "action,paletteId,palettes,colors,atMs"],
    ["art-gradient", "art-color-studio", "action,space,stops,samples,atMs"],
    ["art-export", "art-color-studio", "format,palettes,length,atMs"],
    ["art-invalid", "art-color-studio", "code,input,atMs"],
    ["bio-cell", "biology-cell-explorer", "action,cellId,shown,atMs"],
    ["bio-organelle", "biology-cell-explorer", "action,organelleId,shown,atMs"],
    ["bio-genetics", "biology-cell-explorer", "action,length,effect,atMs"],
    ["bio-sim", "biology-cell-explorer", "action,points,tonicity,atMs"],
    ["bio-export", "biology-cell-explorer", "format,cells,length,atMs"],
    ["bio-invalid", "biology-cell-explorer", "code,input,atMs"],
    ["earth-layer", "geology-earth-explorer", "action,depthKm,layers,atMs"],
    ["earth-rock", "geology-earth-explorer", "action,rockId,shown,atMs"],
    ["earth-plate", "geology-earth-explorer", "action,boundary,plates,atMs"],
    ["earth-quake", "geology-earth-explorer", "action,magnitude,distanceKm,atMs"],
    ["earth-export", "geology-earth-explorer", "format,rocks,length,atMs"],
    ["earth-invalid", "geology-earth-explorer", "code,input,atMs"],
    ["wx-atmosphere", "weather-simulation-lab", "action,altitudeKm,dewPointC,atMs"],
    ["wx-front", "weather-simulation-lab", "action,kind,system,atMs"],
    ["wx-sim", "weather-simulation-lab", "action,steps,state,checksum,atMs"],
    ["wx-forecast", "weather-simulation-lab", "action,observations,trendPerStepC,atMs"],
    ["wx-export", "weather-simulation-lab", "format,steps,length,atMs"],
    ["wx-invalid", "weather-simulation-lab", "code,input,atMs"],
    ["robot-arm", "robotics-arm-simulator", "action,armId,joints,atMs"],
    ["robot-kinematics", "robotics-arm-simulator", "action,reached,joints,atMs"],
    ["robot-program", "robotics-arm-simulator", "action,state,waypoints,atMs"],
    ["robot-safety", "robotics-arm-simulator", "action,warnings,obstacles,atMs"],
    ["robot-export", "robotics-arm-simulator", "format,waypoints,length,atMs"],
    ["robot-invalid", "robotics-arm-simulator", "code,input,atMs"],
    ["marine-port", "marine-navigation", "action,code,shown,atMs"],
    ["marine-route", "marine-navigation", "action,distanceNm,etaHours,atMs"],
    ["marine-voyage", "marine-navigation", "action,voyageId,legs,atMs"],
    ["marine-tide", "marine-navigation", "action,heightM,port,atMs"],
    ["marine-export", "marine-navigation", "format,voyages,length,atMs"],
    ["marine-invalid", "marine-navigation", "code,input,atMs"],
    ["interior-item", "interior-room-designer", "action,itemId,shown,atMs"],
    ["interior-room", "interior-room-designer", "action,areaSqm,atMs"],
    ["interior-layout", "interior-room-designer", "action,layoutId,items,atMs"],
    ["interior-style", "interior-room-designer", "action,value,colors,atMs"],
    ["interior-export", "interior-room-designer", "format,layouts,length,atMs"],
    ["interior-invalid", "interior-room-designer", "code,input,atMs"],
  ];
  // Dynamic intent families: the type is built by
  // concatenation, so no literal exists to scan.
  // auditSources expands these and checks the
  // prefix still appears in the owning source.
  var DYNAMIC = [
    { file: "file-manager-model.js", prefix: "file-",
      owner: "file-manager",
      types: ["file-copy", "file-move"] },
    { file: "system-monitor-model.js",
      prefix: "process-", owner: "system-monitor",
      types: ["process-terminate", "process-kill",
        "process-suspend", "process-resume",
        "process-renice"] },
    { file: "system-monitor-model.js",
      prefix: "service-", owner: "system-monitor",
      types: ["service-start", "service-stop",
        "service-restart"] },
    { file: "virtualization-model.js", prefix: "vm-",
      owner: "virtualization",
      types: ["vm-create", "vm-clone", "vm-delete",
        "vm-start", "vm-stop", "vm-pause",
        "vm-resume", "vm-suspend", "vm-reset",
        "vm-snapshot-create", "vm-snapshot-restore",
        "vm-snapshot-delete"] },
    { file: "virtualization-model.js",
      prefix: "container-", owner: "virtualization",
      types: ["container-create", "container-clone",
        "container-delete", "container-start",
        "container-stop", "container-pause",
        "container-resume", "container-suspend",
        "container-reset", "container-snapshot-create",
        "container-snapshot-restore",
        "container-snapshot-delete"] }
  ];
  // Listener-event type literals (emit/emitTo/var ev)
  // are not intents and are excluded from the audit;
  // named here so the exclusion is auditable itself.
  var EVENT_TYPES = ["a11y-change", "clear",
    "dispatch", "entries", "file-op-queued",
    "folder-created", "folder-deleted", "output",
    "permission", "query", "reset", "restore",
    "setting", "settings-reset"];

  // isObj: reports whether a value is a plain object (not null, not an
  // array).
  function isObj(v) {
    return !!v && typeof v === "object" &&
      !Array.isArray(v);
  }
  // kindOk: returns the kind ok.
  function kindOk(kind, v) {
    if (kind === "any") return v !== undefined;
    if (kind === "array") return Array.isArray(v);
    if (kind === "object") return isObj(v);
    if (kind === "number")
      return typeof v === "number" && isFinite(v);
    return typeof v === kind;
  }
  // cloneEntry: returns the clone entry.
  function cloneEntry(e) {
    return { type: e.type, owner: e.owner,
      hostMethod: e.hostMethod,
      required: JSON.parse(JSON.stringify(e.required)),
      optional: JSON.parse(JSON.stringify(e.optional)) };
  }
  // sameEntry: returns the same entry.
  function sameEntry(a, b) {
    return JSON.stringify(cloneEntry(a)) ===
      JSON.stringify(cloneEntry(b));
  }
  // cleanFields: returns the clean fields.
  function cleanFields(raw, errors, label) {
    var out = {};
    if (raw === undefined) return out;
    if (!isObj(raw)) {
      errors.push("bad-" + label);
      return out;
    }
    for (var k in raw) {
      if (!Object.prototype.hasOwnProperty.call(raw, k))
        continue;
      if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(k) ||
          !KINDS[raw[k]])
        errors.push("bad-field:" + k);
      else out[k] = raw[k];
    }
    return out;
  }

  // createIntentRegistry: creates the intent registry model with
  // validated state and intents.
  function createIntentRegistry() {
    var entries = {}; // type -> entry
    var order = [];

    // registerIntent: registers the intent.
    function registerIntent(raw) {
      var errors = [];
      if (!isObj(raw))
        return { ok: false, errors: ["bad-entry"] };
      if (typeof raw.type !== "string" ||
          !TYPE_RE.test(raw.type))
        errors.push("bad-type");
      if (typeof raw.owner !== "string" || !raw.owner ||
          raw.owner.length > 64)
        errors.push("bad-owner");
      if (raw.hostMethod !== undefined &&
          raw.hostMethod !== null &&
          (typeof raw.hostMethod !== "string" ||
           !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(
             raw.hostMethod)))
        errors.push("bad-host-method");
      var entry = { type: raw.type, owner: raw.owner,
        hostMethod: raw.hostMethod || null,
        required: cleanFields(raw.required, errors,
          "required"),
        optional: cleanFields(raw.optional, errors,
          "optional") };
      if (errors.length)
        return { ok: false, errors: errors };
      var prev = entries[entry.type];
      if (prev) {
        if (sameEntry(prev, entry))
          return { ok: true, idempotent: true,
            entry: cloneEntry(prev) };
        return { ok: false,
          errors: ["conflicting-entry:" + entry.type] };
      }
      entries[entry.type] = entry;
      order.push(entry.type);
      return { ok: true, entry: cloneEntry(entry) };
    }

    // validateIntent: validates the intent.
    function validateIntent(intent, opts) {
      opts = opts || {};
      if (!isObj(intent) ||
          typeof intent.type !== "string" ||
          !intent.type)
        return { ok: false, known: false, type: null,
          errors: ["bad-intent"], extraFields: [] };
      // Own-property lookup: a type like
      // "__proto__"/"constructor" must read as
      // unknown, not as an inherited entry
      // (0.99.13 fuzz find: it threw).
      var entry = Object.prototype
        .hasOwnProperty.call(entries, intent.type)
        ? entries[intent.type] : null;
      if (!entry) {
        return { ok: !!opts.allowUnknown, known: false,
          type: intent.type,
          errors: opts.allowUnknown ? []
            : ["unknown-intent:" + intent.type],
          warnings: opts.allowUnknown
            ? ["unknown-intent:" + intent.type] : [],
          extraFields: [] };
      }
      var errors = [], extra = [];
      for (var f in entry.required) {
        if (intent[f] === undefined)
          errors.push("missing-field:" + f);
        else if (!kindOk(entry.required[f], intent[f]))
          errors.push("bad-field-kind:" + f);
      }
      for (var g in entry.optional)
        if (intent[g] !== undefined &&
            !kindOk(entry.optional[g], intent[g]))
          errors.push("bad-field-kind:" + g);
      for (var k in intent) {
        if (!Object.prototype.hasOwnProperty.call(
            intent, k) || k === "type") continue;
        if (!(k in entry.required) &&
            !(k in entry.optional))
          extra.push(k);
      }
      return { ok: errors.length === 0, known: true,
        type: intent.type, owner: entry.owner,
        hostMethod: entry.hostMethod, errors: errors,
        extraFields: extra };
    }

    // validateIntents: validates the intents.
    function validateIntents(intents, opts) {
      var results = [], ok = true, unknown = [];
      if (!Array.isArray(intents))
        return { ok: false, results: [],
          unknown: [], errors: ["not-a-list"] };
      for (var i = 0; i < intents.length; i++) {
        var r = validateIntent(intents[i], opts);
        results.push(r);
        if (!r.ok) ok = false;
        if (!r.known && r.type) unknown.push(r.type);
      }
      return { ok: ok, results: results,
        unknown: unknown };
    }

    // Drift check against a host adapter's routed set:
    // every routed type must be registered with that
    // host method, and every registered host method
    // must actually be routed.
    function auditHostRoutes(routedTypes) {
      var routed = {}, missing = [], unrouted = [];
      (routedTypes || []).forEach(function (t) {
        routed[t] = true;
        if (!entries[t] || !entries[t].hostMethod)
          missing.push(t);
      });
      order.forEach(function (t) {
        if (entries[t].hostMethod && !routed[t])
          unrouted.push(t);
      });
      return { ok: !missing.length && !unrouted.length,
        missing: missing, unrouted: unrouted };
    }

    // Register every app-model intent (0.99.10).
    // Idempotent on a complete registry; conflicts
    // (a type already registered differently) are
    // reported by name, never overwritten.
    function registerAppIntents() {
      var registered = 0, conflicts = [];
      APP.forEach(function (row) {
        var optional = {};
        if (row[2]) row[2].split(",").forEach(
          function (f) { optional[f] = "any"; });
        var r = registerIntent({ type: row[0],
          owner: row[1], hostMethod: null,
          required: {}, optional: optional });
        if (r.ok && !r.idempotent) registered++;
        else if (!r.ok) conflicts.push(row[0]);
      });
      return { ok: !conflicts.length,
        registered: registered, conflicts: conflicts,
        total: order.length };
    }

    // Completeness audit (0.99.10): scan model
    // sources {file: text} for intent type literals
    // and compare with this registry. Comment lines
    // are stripped (registry-audit precedent);
    // listener-event literals (emit({type:...}),
    // emitTo(listeners,{type:...}), var ev={type:...})
    // are excluded; ternary types count both
    // branches; dynamic families expand from
    // DYNAMIC with their prefix checked present.
    // Prelude publish/unpublish-dock have no model
    // source and are exempt from the stale check.
    function auditSources(sources) {
      var observed = {}; // type -> {owner: true}
      var events = {};
      // note: returns the note.
      function note(type, owner) {
        if (!observed[type]) observed[type] = {};
        observed[type][owner] = true;
      }
      sources = sources || {};
      Object.keys(sources).forEach(function (file) {
        var src = sources[file];
        if (typeof src !== "string") return;
        var owner = file.replace(/(-model)?\.js$/, "");
        var code = src.split("\n").filter(
          function (line) {
            return line.replace(/^\s+/, "")
              .indexOf("//") !== 0;
          }).join("\n");
        var re = /type:\s*(?:(?:[^";}]|"(?:[^"]*)"){0,80}?\?\s*)?"([a-z][a-z0-9-]*)"/g;
        var m;
        while ((m = re.exec(code)) !== null) {
          var pre = code.slice(
            Math.max(0, m.index - 30), m.index);
          var type = m[1];
          if (/(emit\(|emitTo\(listeners,|var ev =)\s*\{\s*$/
              .test(pre)) {
            events[type] = true;
            continue;
          }
          if (type.charAt(type.length - 1) === "-")
            continue; // dynamic prefix, see DYNAMIC
          note(type, owner);
          if (m[0].indexOf("?") >= 0) {
            var rest = code.slice(re.lastIndex);
            var m2 = /^\s*:\s*"([a-z][a-z0-9-]*)"/
              .exec(rest);
            if (m2) note(m2[1], owner);
          }
        }
      });
      var dynamicMissing = [];
      DYNAMIC.forEach(function (fam) {
        var src = sources[fam.file];
        if (typeof src !== "string" ||
            src.indexOf('"' + fam.prefix + '"') < 0) {
          dynamicMissing.push(fam.prefix);
          return;
        }
        fam.types.forEach(function (t) {
          note(t, fam.owner);
        });
      });
      var unregistered = [], stale = [],
        ownerMismatch = [];
      Object.keys(observed).forEach(function (t) {
        if (!entries[t]) unregistered.push(t);
        else if (!observed[t][entries[t].owner])
          ownerMismatch.push(t);
      });
      order.forEach(function (t) {
        if (!observed[t] && t !== "publish-dock" &&
            t !== "unpublish-dock") stale.push(t);
      });
      unregistered.sort(); stale.sort();
      ownerMismatch.sort();
      return { ok: !unregistered.length &&
          !stale.length && !ownerMismatch.length &&
          !dynamicMissing.length,
        observed: Object.keys(observed).length,
        registered: order.length,
        unregistered: unregistered, stale: stale,
        ownerMismatch: ownerMismatch,
        dynamicMissing: dynamicMissing,
        eventsIgnored: Object.keys(events).sort() };
    }

    var registry = {
      registerIntent: registerIntent,
      registerAppIntents: registerAppIntents,
      auditSources: auditSources,
      validateIntent: validateIntent,
      validateIntents: validateIntents,
      auditHostRoutes: auditHostRoutes,
      // has: reports whether it has .
      has: function (type) {
        return Object.prototype
          .hasOwnProperty.call(entries, type);
      },
      // get: returns.
      get: function (type) {
        return Object.prototype
            .hasOwnProperty.call(entries, type)
          ? cloneEntry(entries[type]) : null;
      },
      // types: returns the types.
      types: function () { return order.slice(0); },
      // entries: returns the entries.
      entries: function () {
        return order.map(function (t) {
          return cloneEntry(entries[t]);
        });
      }
    };
    CORE.forEach(function (c) {
      registerIntent({ type: c[0], owner: c[1],
        hostMethod: c[2], required: c[3],
        optional: c[4] });
    });
    return registry;
  }

  var core = createIntentRegistry();
  core.registerAppIntents();
  return { createIntentRegistry: createIntentRegistry,
    registerIntent: core.registerIntent,
    registerAppIntents: core.registerAppIntents,
    auditSources: core.auditSources,
    validateIntent: core.validateIntent,
    validateIntents: core.validateIntents,
    auditHostRoutes: core.auditHostRoutes,
    has: core.has, get: core.get, types: core.types,
    entries: core.entries,
    CORE_TYPES: CORE.map(function (c) {
      return c[0]; }),
    APP_TYPES: APP.map(function (r) { return r[0]; }),
    DYNAMIC: DYNAMIC, EVENT_TYPES: EVENT_TYPES };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = IntentRegistry;
if (typeof globalThis !== "undefined")
  globalThis.IntentRegistry = IntentRegistry;
