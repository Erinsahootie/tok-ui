/* Shared contract-v2 state for the platform hosts:
 * fullscreen state/output and the single-flight file
 * dialog result store. Included by exactly one host
 * translation unit per binary (the same rule as the
 * host itself), so the statics here are the host's.
 * Platform code owns the actual fullscreen/dialog
 * mechanics and event delivery; this file owns the
 * bookkeeping every host would otherwise duplicate:
 * request ids, busy checks, result paths readable
 * until the next accepted request, and the rule that
 * sealing OK with no paths seals FAILED instead. */
#ifndef TOKUI_HOST_V2_COMMON_H
#define TOKUI_HOST_V2_COMMON_H

#include <stdlib.h>
#include <string.h>
#include "tokui_host.h"

static int v2_fs_state = TOKUI_FS_WINDOWED;
static int v2_fs_output = -1;

/* tokui_host_fullscreen_state: returns the confirmed host full-screen
 * state. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_fullscreen_state(void) { return v2_fs_state; }
/* tokui_host_fullscreen_output: returns the output the host window is
 * full-screen on. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_fullscreen_output(void) { return v2_fs_output; }

/* Record a state change; returns 1 when it changed and
 * the host should deliver TOKUI_EV_FULLSCREEN. */
static inline int tokui_v2_fs_set(int state, int output) {
  if (state == v2_fs_state && output == v2_fs_output)
    return 0;
  v2_fs_state = state;
  v2_fs_output = output;
  return 1;
}

static char **v2_dlg_paths;
static int v2_dlg_path_n;
static int v2_dlg_state; /* 0 idle, 1 pending, 2 done */
static int v2_dlg_id;
static int v2_dlg_seq;
static int v2_dlg_result = TOKUI_HOST_NOT_READY;

/* tokui_v2_dialog_clear_paths: clears the stored file-dialog result
 * paths. */
static inline void tokui_v2_dialog_clear_paths(void) {
  for (int i = 0; i < v2_dlg_path_n; i++)
    free(v2_dlg_paths[i]);
  free(v2_dlg_paths);
  v2_dlg_paths = NULL;
  v2_dlg_path_n = 0;
}

/* Validate + claim the single dialog slot. A completed
 * previous result is replaced (it was readable until
 * this accepted request, per the contract). */
static inline int tokui_v2_dialog_begin(
    const TokuiHostFileDialogRequest *req,
    int *request_id_out) {
  int rc = tokui_host_dialog_validate(req);
  if (rc != TOKUI_HOST_OK) return rc;
  if (v2_dlg_state == 1) return TOKUI_HOST_BUSY;
  tokui_v2_dialog_clear_paths();
  v2_dlg_state = 1;
  v2_dlg_result = TOKUI_HOST_BUSY;
  v2_dlg_id = ++v2_dlg_seq;
  if (request_id_out) *request_id_out = v2_dlg_id;
  return TOKUI_HOST_OK;
}

/* tokui_v2_dialog_add_path: returns the v2 dialog add path. */
static inline int tokui_v2_dialog_add_path(
    const char *path) {
  if (!path || v2_dlg_state != 1) return TOKUI_HOST_FAILED;
  if (v2_dlg_path_n >= TOKUI_HOST_MAX_DIALOG_PATHS)
    return TOKUI_HOST_FAILED;
  size_t len = strlen(path);
  char *copy = (char *)malloc(len + 1);
  if (!copy) return TOKUI_HOST_FAILED;
  memcpy(copy, path, len + 1);
  char **grown = (char **)realloc(
      v2_dlg_paths,
      (size_t)(v2_dlg_path_n + 1) * sizeof(char *));
  if (!grown) { free(copy); return TOKUI_HOST_FAILED; }
  v2_dlg_paths = grown;
  v2_dlg_paths[v2_dlg_path_n++] = copy;
  return TOKUI_HOST_OK;
}

/* Seal the pending dialog; returns the sealed code.
 * OK with no paths is a host bug: seal FAILED. */
static inline int tokui_v2_dialog_finish(int code) {
  if (code == TOKUI_HOST_OK && v2_dlg_path_n == 0)
    code = TOKUI_HOST_FAILED;
  if (code != TOKUI_HOST_OK)
    tokui_v2_dialog_clear_paths();
  v2_dlg_state = 2;
  v2_dlg_result = code;
  return code;
}

/* tokui_v2_dialog_id: returns the current file-dialog request id. */
static inline int tokui_v2_dialog_id(void) {
  return v2_dlg_id;
}

/* tokui_host_file_dialog_result_code: returns the file-dialog result
 * code. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_file_dialog_result_code(void) {
  if (v2_dlg_state == 0) return TOKUI_HOST_NOT_READY;
  if (v2_dlg_state == 1) return TOKUI_HOST_BUSY;
  return v2_dlg_result;
}
/* tokui_host_file_dialog_result_count: returns how many paths the file
 * dialog chose. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_file_dialog_result_count(void) {
  return v2_dlg_state == 2 ? v2_dlg_path_n : 0;
}
/* tokui_host_file_dialog_result_path: returns the host file dialog
 * result path. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long tokui_host_file_dialog_result_path(int index,
                                        char *buf,
                                        long cap) {
  if (v2_dlg_state != 2 || index < 0 ||
      index >= v2_dlg_path_n)
    return -1;
  long need = (long)strlen(v2_dlg_paths[index]);
  if (buf && cap > 0)
    memcpy(buf, v2_dlg_paths[index],
           (size_t)(cap < need ? cap : need));
  return need;
}

#endif
