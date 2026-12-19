// A320neo Cockpit for macOS: a window of its own that opens the live cockpit (always the latest build) in the
// system's own web engine (WebKit, the one Safari uses). No browser needed.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running the A320neo Cockpit app");
}
