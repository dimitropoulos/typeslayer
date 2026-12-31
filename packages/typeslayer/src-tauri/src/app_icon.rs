//! `npx typeslayer` starts a program that was never installed, so the desktop doesn't know its icon. On Windows it does,
//! because it's in the `.exe`.

/// Wayland asks for a file, before there's a window
#[cfg(target_os = "linux")]
pub fn prepare(data_dir: &std::path::Path) {
    use typeslayer_core::desktop_entry;

    glib::set_prgname(Some(desktop_entry::APP_ID));
    let icon = include_bytes!("../icons/128x128@2x.png");
    if let Err(error) = desktop_entry::install(icon, data_dir) {
        // it works without an icon too
        tracing::warn!("The window has no icon: {error}");
    }
}

/// The Dock takes it from the app that a program is in. Tauri sets it for a program on its own, but only in development.
#[cfg(target_os = "macos")]
pub fn show_in_dock() {
    use objc2::{AllocAnyThread, MainThreadMarker};
    use objc2_app_kit::{NSApplication, NSImage};
    use objc2_foundation::NSData;

    let is_in_app = std::env::current_exe()
        .is_ok_and(|program| program.to_string_lossy().contains(".app/Contents/MacOS/"));
    let Some(main_thread) = MainThreadMarker::new().filter(|_| !is_in_app) else {
        return;
    };
    let data = NSData::with_bytes(include_bytes!("../icons/icon.icns"));
    if let Some(icon) = NSImage::initWithData(NSImage::alloc(), &data) {
        let app = NSApplication::sharedApplication(main_thread);
        // SAFETY: it's a valid image, and this is the main thread
        unsafe { app.setApplicationIconImage(Some(&icon)) };
    }
}
