// A terminal in a program that's a snap (like VS Code on Ubuntu) tells GTK to load the parts that are in that snap. Those are
// made for another version of the system, so the app wouldn't start: https://github.com/dimitropoulos/typeslayer/issues/9

const NAMES = [
  "GDK_PIXBUF_MODULEDIR",
  "GDK_PIXBUF_MODULE_FILE",
  "GIO_MODULE_DIR",
  "GSETTINGS_SCHEMA_DIR",
  "GTK_EXE_PREFIX",
  "GTK_IM_MODULE_FILE",
  "GTK_PATH",
  "LD_LIBRARY_PATH",
  "LOCPATH",
];
/** Where VS Code keeps what it was before */
const ORIGINAL = "_VSCODE_SNAP_ORIG";

/** Whether it's in the files of a snap, or in what's made from those in `~/snap` */
const isFromSnap = path => path.includes("/snap/");

export const withoutSnap = env => {
  const result = { ...env };
  for (const name of NAMES) {
    const paths = (env[name] ?? "").split(":");
    if (!paths.some(isFromSnap)) {
      continue;
    }
    const others =
      env[name + ORIGINAL] ||
      paths.filter(path => path && !isFromSnap(path)).join(":");
    if (others) {
      result[name] = others;
    } else {
      delete result[name];
    }
  }
  return result;
};
