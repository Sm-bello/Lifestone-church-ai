use std::sync::Mutex;

use tauri::State;

use crate::state::AppState;
use lifestone_audio::DeviceInfo;

/// List all available audio input devices.
#[tauri::command]
pub fn get_audio_devices(
    _state: State<'_, Mutex<AppState>>,
) -> Result<Vec<DeviceInfo>, String> {
    lifestone_audio::device::enumerate_devices().map_err(|e| e.to_string())
}

/// List all available audio output devices (speakers, headphones, HDMI TV/projector audio).
#[tauri::command]
pub fn get_audio_output_devices(
    _state: State<'_, Mutex<AppState>>,
) -> Result<Vec<DeviceInfo>, String> {
    lifestone_audio::device::enumerate_output_devices().map_err(|e| e.to_string())
}
