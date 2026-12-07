#[cfg(target_os = "windows")]
mod native;

#[cfg(target_os = "windows")]
pub use native::run;

#[cfg(not(target_os = "windows"))]
pub fn run() -> Result<(), String> {
    Err("目前原生桌面版的發行目標為 Windows 11。".into())
}
