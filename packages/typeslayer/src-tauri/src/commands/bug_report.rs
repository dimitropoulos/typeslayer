use crate::{
    app_data::{AppData, AppMode},
    bug_report::{self, BugReportFile, DESCRIPTION, STDERR, STDOUT},
    feedback::{self, Feedback, Receipt},
};
use std::{fs::File, io::Cursor, path::PathBuf};
use tauri::State;
use tokio::sync::Mutex;

#[tauri::command]
pub async fn get_bug_report_files(
    state: State<'_, &Mutex<AppData>>,
) -> Result<Vec<BugReportFile>, String> {
    Ok(bug_report::files(&*state.lock().await))
}

fn texts<'a>(
    description: &'a str,
    stdout: &'a Option<String>,
    stderr: &'a Option<String>,
) -> Vec<(&'static str, &'a str)> {
    let mut texts = vec![(DESCRIPTION, description)];
    for (name, text) in [(STDOUT, stdout), (STDERR, stderr)] {
        if let Some(text) = text {
            texts.push((name, text));
        }
    }
    texts
}

#[tauri::command]
pub async fn create_bug_report(
    state: State<'_, &Mutex<AppData>>,
    description: String,
    stdout: Option<String>,
    stderr: Option<String>,
) -> Result<String, String> {
    let files = bug_report::files(&*state.lock().await);
    let path = bug_report::downloads_dir()?.join(bug_report::filename());
    tauri::async_runtime::spawn_blocking(move || {
        let file = File::create(&path).map_err(|e| format!("Failed to create zip file: {e}"))?;
        bug_report::write_zip(file, &texts(&description, &stdout, &stderr), &files)?;
        Ok(path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Sends what somebody wrote in the app. The bug report has what the form shows, and it's not stored on this computer.
#[tauri::command]
pub async fn send_feedback(
    state: State<'_, &Mutex<AppData>>,
    mut feedback: Feedback,
    attach_bug_report: bool,
    stdout: Option<String>,
    stderr: Option<String>,
) -> Result<Receipt, String> {
    let files = {
        let app = state.lock().await;
        feedback.version = app.version.clone();
        feedback.platform = app.platform.clone();
        bug_report::files(&app)
    };
    feedback.client = feedback::FROM_THE_APP.to_string();
    let report = if attach_bug_report {
        let description = feedback.to_string();
        let zip = tauri::async_runtime::spawn_blocking(move || {
            let texts = texts(&description, &stdout, &stderr);
            bug_report::write_zip(Cursor::new(Vec::new()), &texts, &files)
        });
        Some(zip.await.map_err(|e| e.to_string())??.into_inner())
    } else {
        None
    };
    feedback::send(&feedback::address(), &feedback, report).await
}

#[tauri::command]
pub async fn upload_bug_report(
    state: State<'_, &Mutex<AppData>>,
    zip_path: String,
) -> Result<(), String> {
    let zip_path = PathBuf::from(zip_path);
    if !zip_path.exists() {
        return Err("Zip file does not exist".to_string());
    }

    let mut app = state.lock().await;
    app.clear_outputs_dir().await?;
    let outputs_dir = app.outputs_dir();
    let project_root =
        tauri::async_runtime::spawn_blocking(move || bug_report::unpack(&zip_path, &outputs_dir))
            .await
            .map_err(|e| e.to_string())??;

    // it has the version in it, and the outputs would be cleared if that's another one
    app.update_typeslayer_config_toml().await;
    *app = AppData::new(app.data_dir.clone(), AppMode::GUI)
        .await
        .map_err(|e| format!("Failed to reinitialize app data: {e}"))?;

    // Only for your own bug reports. Somebody else's project isn't here, and then it stays at the current one. It has to
    // be after the rest, because that prefers the directory that the app was started in.
    if let Some(project_root) = project_root {
        app.set_project_root(project_root).await?;
        app.update_typeslayer_config_toml().await;
    }
    Ok(())
}
