#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Manager,
};

fn config_path() -> PathBuf {
    let base = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("AikoMateOpenSource");
    let _ = fs::create_dir_all(&dir);
    dir.join("general_config.json")
}

#[tauri::command]
fn get_general_config() -> Result<Value, String> {
    let path = config_path();
    if !path.exists() {
        return Ok(json!({
            "name": "AikoMate",
            "provider": "ollama",
            "ollama": { "base_url": "http://localhost:11434", "model": "qwen3:8b" },
            "avatars": [],
            "focusedAvatarId": null
        }));
    }
    let text = fs::read_to_string(path).map_err(|e| e.to_string())?;
    let clean = text.trim_start_matches('\u{feff}');
    serde_json::from_str(clean).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_general_config(patch: Value) -> Result<Value, String> {
    let mut current = get_general_config()?;
    if let (Some(curr_obj), Some(patch_obj)) = (current.as_object_mut(), patch.as_object()) {
        for (k, v) in patch_obj {
            curr_obj.insert(k.clone(), v.clone());
        }
    }
    let path = config_path();
    let json = serde_json::to_string_pretty(&current).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())?;
    Ok(current)
}

#[derive(Serialize, Deserialize)]
struct ChatMessage {
    role: String,
    content: String,
}

#[tauri::command]
async fn chat_ollama(
    base_url: Option<String>,
    model: Option<String>,
    messages: Vec<ChatMessage>,
) -> Result<String, String> {
    let url = format!(
        "{}/api/chat",
        base_url
            .unwrap_or_else(|| "http://localhost:11434".to_string())
            .trim_end_matches('/')
    );
    let model_name = model.unwrap_or_else(|| "qwen3:8b".to_string());
    let body = json!({
        "model": model_name,
        "messages": messages,
        "stream": false,
        "think": false
    });
    let client = reqwest::Client::new();
    let res = client
        .post(&url)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Ollama request failed: {e}"))?;
    if !res.status().is_success() {
        return Err(format!("Ollama returned HTTP {}", res.status()));
    }
    let data: Value = res.json().await.map_err(|e| e.to_string())?;
    Ok(data["message"]["content"]
        .as_str()
        .unwrap_or("")
        .to_string())
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let show_i = MenuItem::with_id(app, "show", "Show AikoMate", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Quit AikoMate", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &quit_i])?;

            TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("AikoMate (Rust)")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_general_config,
            save_general_config,
            chat_ollama
        ])
        .run(tauri::generate_context!())
        .expect("error while running AikoMate Rust/Tauri app");
}
