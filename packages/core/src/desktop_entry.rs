//! An app can't tell a Wayland desktop what its icon is. The desktop looks for a `.desktop` file that's called like the
//! app, and nobody installs one with `npx typeslayer`. Without it, the icon is the logo of Wayland.

use std::{
    env, fs, io,
    path::{Path, PathBuf},
};

/// What the window says that it's called. The file has to have the same name.
pub const APP_ID: &str = "typeslayer";

/// In the first line, so that a file that somebody else wrote stays as it is
const MARKER: &str = "# TypeSlayer writes this when it starts, so that its window has an icon";

/// Writes the file if it's needed. That's quick, and it has to happen before there's a window.
pub fn install(icon: &[u8], data_dir: &Path) -> io::Result<()> {
    let is_set = |name: &str| env::var_os(name).filter(|value| !value.is_empty());
    if is_set("WAYLAND_DISPLAY").is_none() {
        return Ok(());
    }
    let Some(home) = is_set("XDG_DATA_HOME")
        .map(PathBuf::from)
        .or_else(|| Some(PathBuf::from(is_set("HOME")?).join(".local/share")))
    else {
        return Ok(());
    };
    let shared = is_set("XDG_DATA_DIRS").unwrap_or_else(|| "/usr/local/share:/usr/share".into());
    let shared: Vec<PathBuf> = env::split_paths(&shared).collect();
    install_in(&home, &shared, icon, data_dir, &env::current_exe()?)
}

fn install_in(
    home: &Path,
    shared: &[PathBuf],
    icon: &[u8],
    data_dir: &Path,
    program: &Path,
) -> io::Result<()> {
    let file = |dir: &Path| dir.join(format!("applications/{APP_ID}.desktop"));

    // the .deb and the .rpm have their own
    if shared.iter().any(|dir| dir != home && file(dir).exists()) {
        return Ok(());
    }
    let entry_file = file(home);
    let existing = fs::read_to_string(&entry_file).ok();
    if existing
        .as_ref()
        .is_some_and(|entry| !entry.starts_with(MARKER))
    {
        return Ok(());
    }

    let icon_file = data_dir.join("icon.png");
    if fs::read(&icon_file).ok().as_deref() != Some(icon) {
        fs::create_dir_all(data_dir)?;
        fs::write(&icon_file, icon)?;
    }
    let entry = entry(&std::path::absolute(icon_file)?, program);
    if existing.as_ref() != Some(&entry) {
        fs::create_dir_all(home.join("applications"))?;
        fs::write(entry_file, entry)?;
    }
    Ok(())
}

/// It isn't in the menu of the desktop, because nobody asked for that
fn entry(icon: &Path, program: &Path) -> String {
    let icon = icon.to_string_lossy().replace('\\', "\\\\");
    let program = quote(&program.to_string_lossy());
    format!(
        "{MARKER}
[Desktop Entry]
Type=Application
Name=TypeSlayer
Icon={icon}
Exec={program}
StartupWMClass={APP_ID}
NoDisplay=true
"
    )
}

/// For `Exec`, where a path can have spaces only in quotes. A backslash is escaped twice: in the quotes, and in the file.
fn quote(argument: &str) -> String {
    let mut quoted = String::from("\"");
    for character in argument.chars() {
        match character {
            '"' | '`' | '$' => quoted.extend(["\\\\", character.encode_utf8(&mut [0; 4])]),
            '\\' => quoted.push_str("\\\\\\\\"),
            '%' => quoted.push_str("%%"),
            _ => quoted.push(character),
        }
    }
    quoted.push('"');
    quoted
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Dirs {
        root: PathBuf,
        home: PathBuf,
        shared: PathBuf,
        data: PathBuf,
    }

    impl Dirs {
        fn new(name: &str) -> Self {
            let root = env::temp_dir().join(format!("typeslayer-{name}-{}", std::process::id()));
            Self {
                home: root.join("home"),
                shared: root.join("shared"),
                data: root.join("data"),
                root,
            }
        }

        fn install(&self, program: &str) -> Option<String> {
            install_in(
                &self.home,
                std::slice::from_ref(&self.shared),
                b"an icon",
                &self.data,
                Path::new(program),
            )
            .unwrap();
            fs::read_to_string(self.home.join("applications/typeslayer.desktop")).ok()
        }
    }

    impl Drop for Dirs {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.root);
        }
    }

    #[test]
    fn writes_the_file_and_the_icon() {
        let dirs = Dirs::new("desktop-entry");
        let entry = dirs.install("/a/typeslayer").unwrap();
        let icon = dirs.data.join("icon.png");
        assert!(entry.contains(&format!("\nIcon={}\n", icon.display())));
        assert!(entry.contains("\nExec=\"/a/typeslayer\"\n"));
        assert_eq!(fs::read(icon).unwrap(), b"an icon");

        // `npx` has another folder for every version
        let entry = dirs.install("/b/typeslayer").unwrap();
        assert!(entry.contains("\nExec=\"/b/typeslayer\"\n"));
    }

    #[test]
    fn leaves_the_file_of_somebody_else() {
        let dirs = Dirs::new("desktop-entry-by-hand");
        let file = dirs.home.join("applications/typeslayer.desktop");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, "[Desktop Entry]\nName=mine\n").unwrap();
        assert_eq!(
            dirs.install("/a/typeslayer").unwrap(),
            "[Desktop Entry]\nName=mine\n"
        );
    }

    #[test]
    fn does_nothing_if_it_is_installed_for_everybody() {
        let dirs = Dirs::new("desktop-entry-installed");
        let file = dirs.shared.join("applications/typeslayer.desktop");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, "").unwrap();
        assert_eq!(dirs.install("/a/typeslayer"), None);
        assert!(!dirs.data.exists());
    }

    #[test]
    fn quotes_what_is_special_in_a_command() {
        assert_eq!(quote("/a b/100%/$x"), r#""/a b/100%%/\\$x""#);
        assert_eq!(quote(r"/a\b"), r#""/a\\\\b""#);
    }
}
