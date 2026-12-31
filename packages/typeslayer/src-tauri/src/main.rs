// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tokio::sync::Mutex;

use typeslayer_lib::{
    app_data::{AppData, AppMode},
    launch::{self, LaunchStage},
    run_mcp_server, run_tauri_app,
    utils::get_typeslayer_base_data_dir,
};

#[tokio::main]
async fn main() -> Result<(), String> {
    let args: Vec<String> = std::env::args().collect();
    let mode = if args.len() > 1 && args[1] == "mcp" {
        AppMode::MCP
    } else {
        AppMode::GUI
    };

    let data_dir = get_typeslayer_base_data_dir();
    launch::begin(data_dir.clone(), mode.clone());

    if mode != AppMode::MCP {
        // you can't use the regular logging in MCP mode, because it uses stdout and gets confused if you send logs to it
        typeslayer_lib::log::init(data_dir.clone());
    }

    let app_data = AppData::new(data_dir, mode.clone())
        .await
        .inspect_err(|error| launch::failed(error))?;
    launch::belongs_to(&app_data.session_id);

    if mode == AppMode::MCP {
        // In MCP mode, stdout is reserved for JSON-RPC protocol, so no HTTP server or GUI
        tokio::spawn(async {
            // there's nothing that shows that it works, but by then an agent has talked to it
            tokio::time::sleep(std::time::Duration::from_secs(10)).await;
            launch::is_ready();
        });
        let result = run_mcp_server(app_data).await;
        if let Err(e) = &result {
            eprintln!("MCP server error: {e}");
            launch::failed(&format!("MCP server error: {e}"));
        }
        // Not by returning, because that waits for the next message on stdin
        std::process::exit(result.is_err().into());
    } else {
        // the root of our application (single instance shared by all components)
        let app_data = &*Box::leak(Box::new(Mutex::new(app_data)));

        // GUI mode: Spawn HTTP server and Tauri app with shared AppData

        // The listener is bound here to make sure the address is open for connections.
        launch::reached(LaunchStage::Port);
        let listener = tokio::net::TcpListener::bind("127.0.0.1:4765")
            .await
            .map_err(|e| e.to_string())
            .inspect_err(|error| launch::failed(error))?;

        // Spawn HTTP server in background with better error handling
        tokio::task::spawn(async move {
            match typeslayer_lib::run_http_server(app_data, listener).await {
                Ok(_) => println!("HTTP server stopped gracefully"),
                Err(e) => {
                    eprintln!("HTTP server error: {e}");
                    eprintln!("The app will continue but file serving won't work");
                }
            }
        });

        // Run Tauri GUI app with the shared AppData
        launch::reached(LaunchStage::Window);
        launch::watch();
        run_tauri_app(app_data).await;
    }

    Ok(())
}
